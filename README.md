# Sarathi - Pune Municipal Corporation (PMC) Civic Portal

Sarathi is an AI-assisted civic grievance platform for Pune citizens. It simplifies reporting issues like potholes, garbage overflow, water leaks, and drainage blockages by automatically mapping complaints to official PMC departments, ward offices, and Prabhags.

## Project Structure

```
Sarathi website/
├── .vscode/                       # VS Code workspace integration
│   ├── extensions.json            # Recommended extensions (ESLint, Tailwind, Python)
│   ├── launch.json                # 1-click debug configurations (FastAPI + Vite)
│   └── settings.json              # Workspace-specific editor & formatting settings
│
├── frontend/                      # React + Vite Client
│   ├── public/                    # Static assets (robots.txt)
│   ├── src/
│   │   ├── assets/                # Bundled images, SVGs, icons
│   │   ├── components/            # Reusable UI components
│   │   │   ├── common/            # Header, Footer, Icon, ProtectedRoute
│   │   │   └── features/          # ChatBot, Hero, LiveAutomationInspector, MapTeaser, etc.
│   │   ├── context/               # Global state providers (Auth, Theme, Lang)
│   │   ├── hooks/                 # Custom reusable React hooks
│   │   ├── locales/               # Translations (English / Marathi)
│   │   ├── pages/                 # Route-level views (Home, Login, Register, MyComplaints)
│   │   ├── services/              # API clients & network calls
│   │   ├── styles/                # Global CSS & Tailwind layers
│   │   ├── utils/                 # Pure helper functions (image compression)
│   │   ├── App.jsx                # Router & Provider wrapper
│   │   └── main.jsx               # React DOM mount point
│   ├── .env.example               # Template for VITE_ API endpoints
│   ├── .eslintrc.cjs              # Static analysis & lint rules
│   ├── index.html                 # HTML shell
│   ├── package.json
│   └── vite.config.js
│
├── backend/                       # Python / FastAPI Service
│   ├── data/                      # Local JSON datasets & dictionaries
│   ├── tests/                     # Unit & dry-run verification tests
│   ├── app.py                     # FastAPI server entry point
│   ├── requirements.txt           # Python package requirements
│   ├── .env.example               # Template for API keys & paths
│   └── .gitignore                 # Python specific ignores
│
├── scripts/                       # Local runner scripts (.bat / .js)
├── .gitignore                     # Repository-wide ignore rules
└── README.md                      # Project documentation & runbook
```

## Quick Start (3 Steps)

### Step 1: Install Backend Dependencies
```bash
cd backend
pip install -r requirements.txt
playwright install chromium
```

### Step 2: Start the Backend
**Option A: Double-click the batch file**
```
scripts\start-backend.bat
```

**Option B: Manual command**
```bash
cd backend
python app.py
```

**Success message:**
```
 Starting PMC Bot API...
 API available at: http://localhost:8000
```

### Step 3: Start the Frontend
**Option A: Double-click the batch file**
```
scripts\start-frontend.bat
```

**Option B: In a new terminal**
```bash
npm run dev
```

**Expected output:**
```
VITE v... ready in ... ms

->  Local:   http://localhost:5173/
```

## Test It

### Method 1: Mobile OTP Login (Recommended)
1. Open `http://localhost:3000/login` in your browser.
2. Select the **"Mobile OTP"** tab.
3. Enter your 10-digit registered mobile number (e.g., `8329670176`).
4. Click **"GET OTP"** — the bot will navigate to the PMC portal and trigger the SMS OTP.
5. Enter the 6-digit OTP received on your phone and click **"VERIFY & LOG IN"**!

### Method 2: Password + Captcha Login
1. Select the **"Password + Captcha"** tab.
2. Enter your registered mobile and password.
3. Click **"Log In"** — the bot will automatically fetch and solve the PMC OCR captcha!

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                  Your Sarathi Website                        │
│                   (React + Vite)                             │
│             http://localhost:5173                            │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ HTTP POST
                              │ /api/login
                              ▼
┌─────────────────────────────────────────────────────────────┐
│              PMC Bot API                                     │
│            (FastAPI + Uvicorn)                              │
│             http://localhost:8000                            │
│        (inside ./backend folder)                             │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ Browser Automation
                              │ OCR Recognition
                              ▼
                    ┌──────────────────┐
                    │ PMC Portal       │
                    │ (complaint.pmc)  │
                    └──────────────────┘
```

## File Locations

| What | Where |
|------|-------|
| Bot API code | `./backend/app.py` |
| Bot dependencies | `./backend/requirements.txt` |
| Login form | `./src/pages/Login.jsx` |
| Bot service | `./src/services/botApi.js` |
| Frontend | `./src/` |
| Launch scripts | `./scripts/` |
| Config | `./vite.config.js`, `./tailwind.config.js` |

## Configuration

### Bot API Config
Edit `backend/app.py`:
```python
WAIT_DURATION_SECONDS = 30  # Change wait time at dashboard
MAX_CAPTCHA_ATTEMPTS = 5     # Change retry attempts
TESSERACT_CMD = r"C:\..."    # Change OCR path if installed elsewhere
```

### Frontend Config
Edit `src/services/botApi.js`:
```javascript
const BOT_API_URL = 'http://localhost:8000';  // Bot API location
```

## Checklist

Before running, make sure:

- [ ] Python is installed (`python --version`)
- [ ] Node.js is installed (`node --version`)
- [ ] Tesseract OCR is installed (`C:\Users\rajta\AppData\Local\Programs\Tesseract-OCR\`)
- [ ] Backend dependencies installed (`pip install -r backend/requirements.txt`)
- [ ] Playwright installed (`playwright install chromium`)
- [ ] No other services running on ports 8000 or 5173

## How It Works

1. **User enters credentials** in your React login form
2. **Frontend sends POST request** to bot API (`http://localhost:8000/api/login`)
3. **Bot API receives request** and launches Playwright browser
4. **Playwright navigates** to PMC portal and fills forms
5. **OCR solves captcha** automatically
6. **Bot submits login** and waits for dashboard
7. **Session saved** and response sent back to frontend
8. **User redirected** to dashboard

## Common Tasks

### Check if Bot API is running
```bash
curl http://localhost:8000/api/health
```

### View Bot API documentation
Open: `http://localhost:8000/docs`

### Stop Bot API
Press `Ctrl + C` in the backend terminal

### Stop Frontend
Press `Ctrl + C` in the frontend terminal

### Reset everything
```bash
# Kill any running processes
# Then:
cd backend && python app.py    # Terminal 1
npm run dev                    # Terminal 2
```

## Troubleshooting

| Problem | Solution |
|---------|----------|
| "Port 8000 already in use" | Kill process: `netstat -ano \| findstr :8000` then `taskkill /PID <PID>` |
| "Tesseract not found" | Update `TESSERACT_CMD` path in `app.py` |
| "Playwright not found" | Run `playwright install chromium` |
| "Module not found" errors | Run `pip install -r backend/requirements.txt` |
| Login form not connecting | Make sure bot API is running on port 8000 |

## Documentation

- **Backend Help**: `backend/README.md`
- **Frontend Code**: `src/` folder
- **Bot Service**: `src/services/botApi.js`
- **FastAPI Docs**: `http://localhost:8000/docs`

## Next Time You Use This

1. Open PowerShell/Terminal
2. Run `scripts\start-backend.bat` (or `python app.py` in backend folder)
3. Open another terminal and run `npm run dev` (or `scripts\start-frontend.bat`)
4. Open website in browser
5. Use login form to test

## Production Deployment

Before going live:

1. Add authentication (JWT tokens)
2. Use HTTPS
3. Update CORS settings in `backend/app.py`
4. Store secrets in `.env` file
5. Add rate limiting
6. Use environment variables
7. Deploy backend separately (Heroku, AWS, etc.)
8. Deploy frontend separately (Vercel, Netlify, etc.)

## Need Help?

Check:
- `backend/README.md` for bot-specific help
- `src/` for frontend code
- `backend/app.py` for bot configuration
- Terminal output for error messages

---

**Everything is ready!** Your bot and website are now in one project. 

### Quick Commands Reference
```bash
# Setup (first time)
cd backend && pip install -r requirements.txt && playwright install chromium

# Run backend
cd backend && python app.py

# Run frontend (new terminal)
npm run dev

# Check if running
curl http://localhost:8000/api/health
```

Enjoy your automated PMC bot! 
