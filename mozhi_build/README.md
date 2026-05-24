# 🌿 MOZHI OIL — Full-Stack E-Commerce Platform

Premium cold-pressed oil store built with **Node.js · Express · MongoDB · Vanilla JS**.

---

## ✨ Features

| Module | Details |
|---|---|
| **Frontend** | Single-page app — responsive, dark premium UI |
| **Authentication** | JWT-based login/register, bcrypt passwords, 30-day sessions |
| **Admin Dashboard** | Revenue stats, 30-day revenue, AOV, order status updates, CSV exports |
| **Orders** | COD checkout → saves to MongoDB first → opens WhatsApp with confirmed Order ID |
| **Order Tracking** | Track by Order ID or phone (server + localStorage fallback) |
| **Reviews** | MongoDB-only reviews — no fake/localStorage samples |
| **Visitor Tracking** | Device, OS, browser, IP stored per visit |
| **CSV Exports** | Download orders, customers, and reviews as CSV |
| **Wishlist** | Per-user wishlist synced to MongoDB |
| **First-Order Discount** | 10% off first order — enforced server-side, JWT-gated |
| **Support Chat** | Context-aware in-app chat with order history integration |
| **Razorpay Payments** | UPI, cards, net banking — with server-side signature verification |
| **Legal Pages** | Privacy, Terms, Shipping, Returns, Contact — fully written |

---

## 🚀 Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
```bash
cp .env.example .env
# Edit .env — set MONGO_URI, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
```

### 3. Start server
```bash
# Production
npm start

# Development (auto-reload)
npm run dev
```

### 4. Open in browser
```
http://localhost:5000
```

---

## 🔐 Admin Access

1. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`
2. Start the server — admin account is created/updated automatically
3. Click **Sign In** on the site → enter admin credentials
4. The ⚙️ button appears in the navbar — click to open Admin Dashboard

---

## 📁 Project Structure

```
mozhioil/
├── public/
│   ├── index.html       # Full single-page frontend (all pages + chat + admin)
│   └── assets/          # Logo images (PNG, multiple resolutions)
├── server.js            # Express + MongoDB API + all business logic
├── package.json
├── .env.example         # Environment template — copy to .env before starting
├── .gitignore
└── README.md
```

---

## 🌐 API Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/register` | — | Register new customer |
| POST | `/api/login` | — | Login (returns JWT) |
| GET | `/api/discount/eligibility` | JWT | Check 10% first-order discount |
| POST | `/api/orders` | — | Place COD/Online order |
| GET | `/api/orders/track?q=` | — | Track order by ID or phone |
| GET | `/api/reviews` | — | Fetch all reviews |
| POST | `/api/reviews` | JWT | Submit review |
| GET | `/api/wishlist` | JWT | Get user wishlist |
| POST | `/api/wishlist/toggle` | JWT | Toggle product in wishlist |
| GET | `/api/chat/history` | JWT | Fetch support chat history |
| POST | `/api/chat/message` | JWT | Send support chat message |
| DELETE | `/api/chat/history` | JWT | Clear chat history |
| GET | `/api/admin/stats` | Admin JWT | Revenue + count stats |
| GET | `/api/admin/users` | Admin JWT | All customers |
| GET | `/api/orders` | Admin JWT | All orders (with search/filter) |
| PATCH | `/api/orders/:id/status` | Admin JWT | Update order status |
| GET | `/api/admin/export/orders` | Admin JWT | Download orders CSV |
| GET | `/api/admin/export/users` | Admin JWT | Download customers CSV |
| GET | `/api/admin/export/reviews` | Admin JWT | Download reviews CSV |
| GET | `/api/payment/config` | — | Get Razorpay key |
| POST | `/api/payment/create-order` | — | Create Razorpay order |
| POST | `/api/payment/verify` | — | Verify payment & save order |
| POST | `/api/track` | — | Log visitor analytics event |
| GET | `/api/health` | — | Server + DB health check |

---

## 🛠 Tech Stack

- **Backend:** Node.js, Express 4, Mongoose 8
- **Database:** MongoDB (local or Atlas)
- **Auth:** JWT (`jsonwebtoken`), bcryptjs
- **Frontend:** Vanilla JS, CSS custom properties, no frameworks

---

## 📞 Support

WhatsApp / Phone: **+91 72003 70102**
