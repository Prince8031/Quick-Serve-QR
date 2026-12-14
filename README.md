# 🍽️ Quick Serve QR

### Smart Restaurant Management & QR-Based Ordering System

**Developed by Prince Kumar**

Quick Serve QR is a modern restaurant management platform that enables customers to browse menus and place orders by scanning table-specific QR codes. Restaurant staff can manage orders, kitchen operations, billing, inventory, tables, and employees from a centralized dashboard.

<p align="center">
  **Built with React, TypeScript, Google Apps Script, Google Sheets and Google Drive**
</p>

---

## 🚀 Key Features

### Customer Experience
- Table-specific QR code ordering
- Digital restaurant menu
- Menu categories and item details
- Shopping cart and checkout
- Live order status tracking
- Mobile-friendly customer interface

### Restaurant Management
- Executive dashboard and reports
- Real-time order management
- Kitchen Display System (KDS)
- Table and QR code management
- Menu and category management
- Billing and payment tracking
- Inventory and stock management
- Staff accounts and role-based access
- Audit logs and restaurant settings

### Security
- Server-side authentication
- Role-Based Access Control (RBAC)
- Restaurant-level data isolation
- Password hashing and session management
- Server-side order and billing validation

---

## 🛠️ Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript |
| Build Tool | Vite |
| Backend | Google Apps Script V8 |
| Database | Google Sheets |
| Image Storage | Google Drive |
| Version Control | Git & GitHub |
| Hosting | Vercel (planned deployment) |

---

## 🏗️ Project Architecture

```text
Quick-Serve-QR/
│
├── apps-script/       # Google Apps Script backend
├── public/            # Static public assets
├── src/
│   ├── components/    # UI components and application views
│   ├── lib/           # API client and business logic
│   ├── main.tsx       # Application entry point
│   ├── index.css      # Global styles
│   └── types.ts       # TypeScript types
│
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── .env.example
├── DEPLOYMENT.md
└── README.md
```

---

## ⚙️ Run Locally

### Prerequisites

- Node.js and npm
- Git
- Google account
- Existing Quick Serve QR Google Apps Script backend

### 1. Clone the Repository

```bash
git clone https://github.com/Prince8031/Quick-Serve-QR.git
```

### 2. Open Project

```bash
cd Quick-Serve-QR
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Backend

Create a `.env` file from `.env.example` if using environment-based configuration.

```env
VITE_APPS_SCRIPT_URL="YOUR_GOOGLE_APPS_SCRIPT_WEB_APP_URL"
```

The backend URL should be your deployed Google Apps Script Web App URL ending in `/exec`.

You can also configure the backend through the application's **Apps Script Setup** screen.

### 5. Start Development Server

```bash
npm run dev
```

### 6. Build for Production

```bash
npm run build
```

---

## ☁️ Backend Setup

Quick Serve QR uses Google Apps Script, Google Sheets and Google Drive.

1. Create or use your existing Google Apps Script project.
2. Configure the existing Google Spreadsheet.
3. Set the required Script Properties and permissions.
4. Deploy Apps Script as a Web App.
5. Set **Execute as: Me**.
6. Set customer QR access to **Anyone**.
7. Configure the `/exec` URL in the frontend.

**Important:** Keep the Google Spreadsheet private. Do not publish database credentials, passwords, tokens or private configuration files.

See [DEPLOYMENT.md](DEPLOYMENT.md) for detailed backend deployment instructions.

---

## 🌐 Frontend Deployment

The frontend can be deployed using Vercel.

1. Sign in to [Vercel](https://vercel.com/) with GitHub.
2. Import `Prince8031/Quick-Serve-QR`.
3. Select the Vite framework.
4. Configure the required backend environment variable if needed.
5. Deploy the application.

After deployment, test staff authentication and customer QR ordering against the live Apps Script backend.

---

## 🔐 Important Security Notes

- Never commit `.env` files containing private configuration.
- Never make the Google Spreadsheet publicly accessible.
- Protect all staff and administrative API operations with server-side authorization.
- Only customer-facing QR menu access should be public.
- Test all live operations before using the application in a real restaurant.

---

## 👨‍💻 Developer

**Prince Kumar**

- GitHub: [@Prince8031](https://github.com/Prince8031)
- Project: [Quick Serve QR](https://github.com/Prince8031/Quick-Serve-QR)

---

## ⭐ Project Vision

Quick Serve QR aims to simplify restaurant operations through digital ordering, centralized management, faster kitchen communication, and efficient billing.

**Quick Serve QR — Smarter Ordering, Faster Service.**

If you find this project useful, consider giving the repository a ⭐ on GitHub.
