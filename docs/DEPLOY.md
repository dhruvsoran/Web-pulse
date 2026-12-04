# Deploying WebPulse

## 1. Push to GitHub

```bash
cd webpulse
git init && git add . && git commit -m "WebPulse for SNH'26"
git branch -M main
git remote add origin https://github.com/dhruvsoran/Web-pulse.git
git push -u origin main
```

## 2. Deploy on Vercel (free)

1. Go to vercel.com, choose **Add New → Project**, and import the repo.
2. Keep the detected preset (**Vite**): build command `npm run build`, output directory `dist`.
3. Click **Deploy**. Files in `api/` become serverless functions automatically (`/api/ping`, `/api/orders`, and so on).
4. Open `https://<project>.vercel.app/api/ping`. It should answer `{"ok":1,...}`.

## 3. Optional: durable storage with Neon

Without this, the server keeps deliveries in memory, which is enough for a demo.

1. Create a free project at neon.tech and copy its connection string.
2. In Vercel, open **Project → Settings → Environment Variables**, add `DATABASE_URL` with that value, and redeploy.
3. The tables are created on the first request. The page then reads "Real server connected, Neon Postgres storage".

## 4. Check it end to end

- The top bar should show **API connected**.
- In **Live app**, open an order and mark it delivered. It appears under **Server receipts**.
- Turn Wi-Fi off, deliver another order (it shows "Proof will sync automatically"), then turn Wi-Fi back on. It reaches the server, with "waited N s on the device".
- Disable WebPulse and repeat: the client shows errors and the session table counts them.

## 5. Record a real trip (phone)

1. Open the Vercel URL on your phone, on mobile data.
2. In **Route Memory**, press **Enable location** and allow it, then **Start recording**.
3. Ride something with dead spots (metro, Namo Bharat, a lift, a basement car park). Keep the page open.
4. Press **Stop recording** (the JSON downloads). Repeat on two or three trips along the same route.
5. In **Simulation**, press **Import trips** and pick the files. The last one is replayed; the earlier ones train Route Memory.
