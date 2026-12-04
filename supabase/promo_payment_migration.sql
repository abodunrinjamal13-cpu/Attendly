-- Attendly: atomic promo reservations and discounted Paystack payments

BEGIN;

CREATE TABLE IF NOT EXISTS public.promo_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_code_id UUID NOT NULL REFERENCES public.promo_codes(id) ON DELETE RESTRICT,
  payment_transaction_id UUID NOT NULL UNIQUE
    REFERENCES public.payment_transactions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'redeemed', 'released')),
  reserved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  redeemed_at TIMESTAMPTZ,
  released_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_promo_reservations_capacity
  ON public.promo_reservations (promo_code_id, status);

CREATE INDEX IF NOT EXISTS idx_promo_reservations_user
  ON public.promo_reservations (user_id);

-- A user can have only one outstanding checkout per promo code.
CREATE UNIQUE INDEX IF NOT EXISTS idx_promo_one_active_reservation_per_user
  ON public.promo_reservations (promo_code_id, user_id)
  WHERE status = 'reserved';

ALTER TABLE public.promo_reservations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.promo_reservations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.promo_reservations TO service_role;


-- Prepare a payment and reserve a promo slot atomically.
CREATE OR REPLACE FUNCTION public.prepare_paystack_payment(
  p_user_id UUID,
  p_reference TEXT,
  p_billing_interval TEXT,
  p_promo_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_original_amount BIGINT;
  v_discount_amount BIGINT := 0;
  v_final_amount BIGINT;
  v_promo public.promo_codes%ROWTYPE;
  v_transaction_id UUID;
  v_redemption_count BIGINT;
  v_reservation_count BIGINT;
  v_code TEXT;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_user_id IS NULL
     OR p_reference IS NULL
     OR p_billing_interval NOT IN ('monthly', 'yearly') THEN
    RAISE EXCEPTION 'Invalid payment details';
  END IF;

  v_original_amount := CASE p_billing_interval
    WHEN 'monthly' THEN 150000
    WHEN 'yearly' THEN 1500000
  END;

  v_final_amount := v_original_amount;

  IF NULLIF(TRIM(p_promo_code), '') IS NOT NULL THEN
    v_code := UPPER(TRIM(p_promo_code));

    -- Serialize checkouts using this code.
    SELECT *
    INTO v_promo
    FROM public.promo_codes
    WHERE code = v_code
    FOR UPDATE;

    IF NOT FOUND OR NOT v_promo.is_active THEN
      RAISE EXCEPTION 'Invalid or inactive promo code';
    END IF;

    IF v_promo.starts_at IS NOT NULL AND v_promo.starts_at > NOW() THEN
      RAISE EXCEPTION 'This promo code is not active yet';
    END IF;

    IF v_promo.expires_at IS NOT NULL AND v_promo.expires_at <= NOW() THEN
      RAISE EXCEPTION 'This promo code has expired';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.promo_redemptions
      WHERE promo_code_id = v_promo.id
        AND user_id = p_user_id
    ) THEN
      RAISE EXCEPTION 'You have already used this promo code';
    END IF;

    SELECT COUNT(*)
    INTO v_redemption_count
    FROM public.promo_redemptions
    WHERE promo_code_id = v_promo.id;

    SELECT COUNT(*)
    INTO v_reservation_count
    FROM public.promo_reservations
    WHERE promo_code_id = v_promo.id
      AND status = 'reserved';

    IF v_promo.max_redemptions IS NOT NULL
       AND GREATEST(v_promo.redemption_count, v_redemption_count)
           + v_reservation_count >= v_promo.max_redemptions THEN
      RAISE EXCEPTION 'This promo code has reached its redemption limit';
    END IF;

    IF v_promo.discount_type = 'percentage' THEN
      v_discount_amount := ROUND(
        v_original_amount * v_promo.discount_value / 100.0
      )::BIGINT;
    ELSE
      -- Fixed discounts are stored in naira; payment amounts are in kobo.
      v_discount_amount := v_promo.discount_value::BIGINT * 100;
    END IF;

    v_final_amount := v_original_amount - v_discount_amount;

    IF v_final_amount < 100 THEN
      RAISE EXCEPTION 'This discount cannot be applied to this plan';
    END IF;
  END IF;

  INSERT INTO public.payment_transactions (
    user_id,
    provider,
    reference,
    amount_kobo,
    currency,
    billing_interval,
    status,
    metadata
  )
  VALUES (
    p_user_id,
    'paystack',
    p_reference,
    v_final_amount,
    'NGN',
    p_billing_interval,
    'pending',
    jsonb_build_object(
      'user_id', p_user_id,
      'billing_interval', p_billing_interval,
      'original_amount_kobo', v_original_amount,
      'discount_amount_kobo', v_discount_amount,
      'final_amount_kobo', v_final_amount,
      'promo_code_id', CASE
        WHEN v_promo.id IS NULL THEN NULL
        ELSE v_promo.id::TEXT
      END,
      'promo_code', CASE
        WHEN v_promo.id IS NULL THEN NULL
        ELSE v_promo.code
      END
    )
  )
  RETURNING id INTO v_transaction_id;

  IF v_promo.id IS NOT NULL THEN
    INSERT INTO public.promo_reservations (
      promo_code_id,
      payment_transaction_id,
      user_id
    )
    VALUES (
      v_promo.id,
      v_transaction_id,
      p_user_id
    );
  END IF;

  RETURN jsonb_build_object(
    'success', TRUE,
    'transaction_id', v_transaction_id,
    'amount_kobo', v_final_amount,
    'original_amount_kobo', v_original_amount,
    'discount_amount_kobo', v_discount_amount,
    'promo_code', CASE
      WHEN v_promo.id IS NULL THEN NULL
      ELSE v_promo.code
    END
  );
END;
$function$;


-- Release a reservation only after the backend confirms a failed
-- or abandoned Paystack payment.
CREATE OR REPLACE FUNCTION public.release_promo_reservation(
  p_transaction_id UUID,
  p_user_id UUID,
  p_new_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_transaction public.payment_transactions%ROWTYPE;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_transaction_id IS NULL
     OR p_user_id IS NULL
     OR p_new_status NOT IN ('failed', 'abandoned') THEN
    RAISE EXCEPTION 'Invalid release details';
  END IF;

  SELECT *
  INTO v_transaction
  FROM public.payment_transactions
  WHERE id = p_transaction_id
    AND user_id = p_user_id
    AND provider = 'paystack'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment transaction not found';
  END IF;

  IF v_transaction.status = 'successful' THEN
    RETURN jsonb_build_object('success', TRUE, 'already_paid', TRUE);
  END IF;

  IF v_transaction.status = 'pending' THEN
    UPDATE public.payment_transactions
    SET status = p_new_status, updated_at = NOW()
    WHERE id = p_transaction_id;
  ELSIF v_transaction.status NOT IN ('failed', 'abandoned') THEN
    RAISE EXCEPTION 'Payment cannot release this reservation';
  END IF;

  -- Also release when initialization already marked the transaction failed.
  UPDATE public.promo_reservations
  SET status = 'released', released_at = NOW()
  WHERE payment_transaction_id = p_transaction_id
    AND status = 'reserved';

  RETURN jsonb_build_object('success', TRUE);
END;
$function$;


-- Replace activation with support for discounted amounts and redemptions.
CREATE OR REPLACE FUNCTION public.activate_paystack_subscription(
  p_transaction_id UUID,
  p_user_id UUID,
  p_billing_interval TEXT,
  p_paid_at TIMESTAMPTZ,
  p_gateway_response JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_transaction public.payment_transactions%ROWTYPE;
  v_subscription public.user_subscriptions%ROWTYPE;
  v_period_start TIMESTAMPTZ;
  v_period_end TIMESTAMPTZ;
  v_expected_amount BIGINT;
  v_original_amount BIGINT;
  v_promo_code_id UUID;
  v_discount_amount BIGINT;
  v_has_subscription BOOLEAN := FALSE;
  v_reservation public.promo_reservations%ROWTYPE;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_user_id IS NULL
     OR p_transaction_id IS NULL
     OR p_paid_at IS NULL
     OR p_billing_interval NOT IN ('monthly', 'yearly') THEN
    RAISE EXCEPTION 'Invalid activation details';
  END IF;

  v_expected_amount := CASE p_billing_interval
    WHEN 'monthly' THEN 150000
    WHEN 'yearly' THEN 1500000
  END;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_user_id::TEXT, 0)
  );

  SELECT *
  INTO v_transaction
  FROM public.payment_transactions
  WHERE id = p_transaction_id
    AND user_id = p_user_id
    AND provider = 'paystack'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment transaction not found';
  END IF;

  IF v_transaction.billing_interval <> p_billing_interval
     OR v_transaction.currency <> 'NGN'
     OR v_transaction.amount_kobo < 100
     OR v_transaction.amount_kobo > v_expected_amount THEN
    RAISE EXCEPTION 'Payment transaction details do not match';
  END IF;

  IF v_transaction.status NOT IN ('pending', 'successful') THEN
    RAISE EXCEPTION 'Payment transaction is not eligible for activation';
  END IF;

  v_original_amount := COALESCE(
    (v_transaction.metadata->>'original_amount_kobo')::BIGINT,
    v_expected_amount
  );

  v_discount_amount := COALESCE(
    (v_transaction.metadata->>'discount_amount_kobo')::BIGINT,
    0
  );

  IF v_original_amount <> v_expected_amount
     OR v_discount_amount < 0
     OR v_transaction.amount_kobo <> v_original_amount - v_discount_amount THEN
    RAISE EXCEPTION 'Payment discount details do not match';
  END IF;

  v_promo_code_id := NULLIF(
    v_transaction.metadata->>'promo_code_id',
    ''
  )::UUID;

  SELECT *
  INTO v_subscription
  FROM public.user_subscriptions
  WHERE user_id = p_user_id
  FOR UPDATE;

  v_has_subscription := FOUND;

  IF v_transaction.status = 'successful' AND v_has_subscription THEN
    RETURN jsonb_build_object(
      'success', TRUE,
      'already_processed', TRUE,
      'subscription_status', v_subscription.status,
      'current_period_end', v_subscription.current_period_end
    );
  END IF;

  -- A discounted payment must still own its reserved promo slot.
  IF v_promo_code_id IS NOT NULL THEN
    SELECT *
    INTO v_reservation
    FROM public.promo_reservations
    WHERE payment_transaction_id = p_transaction_id
      AND promo_code_id = v_promo_code_id
      AND user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND OR v_reservation.status <> 'reserved' THEN
      RAISE EXCEPTION 'Promo reservation is missing or no longer valid';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.promo_redemptions
      WHERE promo_code_id = v_promo_code_id
        AND user_id = p_user_id
    ) THEN
      RAISE EXCEPTION 'Promo code has already been redeemed by this user';
    END IF;
  ELSIF v_discount_amount <> 0 THEN
    RAISE EXCEPTION 'Discount has no associated promo code';
  END IF;

  v_period_start := p_paid_at;

  IF v_subscription.current_period_end IS NOT NULL
     AND v_subscription.current_period_end > v_period_start THEN
    v_period_start := v_subscription.current_period_end;
  END IF;

  IF p_billing_interval = 'monthly' THEN
    v_period_end := v_period_start + INTERVAL '1 month';
  ELSE
    v_period_end := v_period_start + INTERVAL '1 year';
  END IF;

  UPDATE public.payment_transactions
  SET
    status = 'successful',
    paid_at = p_paid_at,
    gateway_response = COALESCE(p_gateway_response, '{}'::JSONB)::TEXT,
    updated_at = NOW()
  WHERE id = p_transaction_id;

  INSERT INTO public.user_subscriptions (
    user_id,
    plan_code,
    status,
    billing_interval,
    current_period_start,
    current_period_end,
    cancel_at_period_end,
    cancelled_at,
    updated_at
  )
  VALUES (
    p_user_id,
    'premium',
    'active',
    p_billing_interval,
    v_period_start,
    v_period_end,
    FALSE,
    NULL,
    NOW()
  )
  ON CONFLICT (user_id)
  DO UPDATE SET
    plan_code = 'premium',
    status = 'active',
    billing_interval = EXCLUDED.billing_interval,
    current_period_start = EXCLUDED.current_period_start,
    current_period_end = EXCLUDED.current_period_end,
    cancel_at_period_end = FALSE,
    cancelled_at = NULL,
    updated_at = NOW()
  RETURNING * INTO v_subscription;

  -- Consume the reservation and record redemption in this same transaction.
  IF v_promo_code_id IS NOT NULL THEN
    INSERT INTO public.promo_redemptions (
      promo_code_id,
      user_id,
      payment_transaction_id,
      discount_amount_kobo
    )
    VALUES (
      v_promo_code_id,
      p_user_id,
      p_transaction_id,
      v_discount_amount
    );

    UPDATE public.promo_codes
    SET
      redemption_count = redemption_count + 1,
      updated_at = NOW()
    WHERE id = v_promo_code_id;

    UPDATE public.promo_reservations
    SET status = 'redeemed', redeemed_at = NOW()
    WHERE payment_transaction_id = p_transaction_id
      AND status = 'reserved';
  END IF;

  RETURN jsonb_build_object(
    'success', TRUE,
    'already_processed', FALSE,
    'subscription_status', v_subscription.status,
    'billing_interval', v_subscription.billing_interval,
    'current_period_start', v_subscription.current_period_start,
    'current_period_end', v_subscription.current_period_end
  );
END;
$function$;


REVOKE ALL ON FUNCTION public.prepare_paystack_payment(UUID, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_paystack_payment(UUID, TEXT, TEXT, TEXT)
  TO service_role;

REVOKE ALL ON FUNCTION public.release_promo_reservation(UUID, UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_promo_reservation(UUID, UUID, TEXT)
  TO service_role;

REVOKE ALL ON FUNCTION public.activate_paystack_subscription(
  UUID, UUID, TEXT, TIMESTAMPTZ, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_paystack_subscription(
  UUID, UUID, TEXT, TIMESTAMPTZ, JSONB
) TO service_role;

COMMIT;
