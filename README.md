# ELD Trip Planner — Full Stack Assessment

> **Django + React** · FMCSA 70hr/8-day HOS compliance · OpenStreetMap routing · Canvas ELD log sheets

---

## 🚀 Setup & Run (5 minutes)

### Backend (Django)

```bash
# 1. Install Python dependencies
pip install django djangorestframework django-cors-headers requests

# 2. Go into the backend folder
cd eld_backend

# 3. Run migrations
python manage.py migrate

# 4. Start the server
python manage.py runserver
# → Runs on http://localhost:8000
```

### Frontend (React)

```bash
# In a NEW terminal:
cd eld_frontend

# Install Node dependencies (first time only)
npm install

# Start the dev server
npm start
# → Opens http://localhost:3000
```

---

## 🗂️ Project Structure

```
eld_backend/
├── eld_backend/
│   ├── settings.py        # Django config (CORS enabled)
│   └── urls.py            # Routes → trips app
└── trips/
    ├── hos_engine.py      # ⭐ HOS calculation engine (all rules here)
    ├── views.py           # REST API: geocoding + trip planning
    └── urls.py            # /api/plan/ endpoint

eld_frontend/
└── src/
    └── App.js             # Complete React app (form + map + ELD logs)
```

---

## 🧠 How It Works

### Inputs
| Field | Description |
|---|---|
| Current Location | Where the truck starts (geocoded via Nominatim) |
| Pickup Location | Where cargo is loaded |
| Dropoff Location | Final destination |
| Cycle Hours Used | Hours already used in current 8-day cycle (0–70) |

### HOS Rules Enforced (per FMCSA §395)
- ✅ **11-hour driving limit** per shift
- ✅ **14-hour on-duty window** per shift  
- ✅ **10-hour off-duty rest** resets shift clocks
- ✅ **30-minute rest break** after every 8 cumulative driving hours
- ✅ **70hr/8-day rolling cycle** limit
- ✅ **Fuel stop** every 1,000 miles (30 min on-duty)
- ✅ **1-hour pickup** + **1-hour dropoff** on-duty time
- ✅ **0.5-hour pre/post-trip inspection**

### Outputs
1. **Route map** (OpenStreetMap via Leaflet) with markers & polyline
2. **ELD Daily Log Sheets** drawn on HTML Canvas — one per day
3. **Stop Timeline** — every event chronologically

---

## 🌐 API

```
POST /api/plan/
Content-Type: application/json

{
  "current_location": "Chicago, IL",
  "pickup_location": "Dallas, TX",
  "dropoff_location": "Los Angeles, CA",
  "cycle_hours_used": 20
}
```

Returns: stops array, daily_logs array (with grid entries), summary stats, geocoords.

---

## 🚀 Deployment (Vercel + Railway)

### Backend → Railway
1. Push `eld_backend/` to GitHub
2. New Railway project → Deploy from GitHub
3. Set `ALLOWED_HOSTS=*` env var
4. Railway gives you a URL like `https://your-app.up.railway.app`

### Frontend → Vercel
1. Change `API` constant in `App.js` to your Railway backend URL
2. Push `eld_frontend/` to GitHub
3. Import in Vercel → Deploy

---

Built by Syed Aamir Nazir · Assessment submission
