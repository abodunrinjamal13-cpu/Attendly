# Attendly

**A JML.DEV Product**

Attendly is a web-based attendance and learning platform designed to make classroom attendance easier while giving students access to AI-powered study tools.

**Live application:** https://attendly-hazel-five.vercel.app

## Features

### Attendance Management
- Create and share attendance sessions.
- Collect student attendance through public links.
- Capture student names and optional academic details.
- Configure location verification and attendance radius.
- Manage attendance through a dedicated management link.
- Free attendance functionality.

### StudyMate
- AI-powered study assistance.
- Ask questions about uploaded study materials.
- Generate study revision resources.

### Lecture Notes
- Upload PDF and DOCX study documents.
- Process study materials for AI-assisted learning.
- Work with lecture notes and recordings.
- Review and improve notes with AI.

### Premium and Payments
- Monthly and yearly subscriptions.
- Paystack payment integration.
- Promotional codes and discounts.
- Trial access for eligible users.

## Technology Stack
- React
- TypeScript
- Vite
- Supabase
- Gemini AI
- Deepgram
- Paystack
- Vercel

## Getting Started

### Requirements
- Node.js
- npm
- A Supabase project

### Installation

```bash
git clone https://github.com/abodunrinjamal13-cpu/Attendly
cd attendly
npm install
```

### Environment Variables

Create a `.env.local` file in the project root:

```env
VITE_SUPABASE_URL=https://YOUR_SUPABASE_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Never commit real credentials or private API keys.

### Run Locally

```bash
npm run dev
```

### Build

```bash
npm run build
```

## Available Commands

| Command | Description |
|---|---|
| `npm run dev` | Start development server |
| `npm run build` | Build application |
| `npm run lint` | Run ESLint |
| `npm run preview` | Preview production build |

## Deployment

Attendly uses Vercel for frontend deployment and Supabase for backend services and Edge Functions.

## Security
- Keep `.env.local` private.
- Never expose the Supabase service-role key in frontend code.
- Keep payment and AI provider secrets server-side.

---

**Attendly — Create. Share. Collect. Done.**

Built by **JML.DEV**.