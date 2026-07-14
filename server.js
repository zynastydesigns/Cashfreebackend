// server.js
// A tiny backend that safely creates and checks Cashfree payment orders.
// Your Cashfree SECRET KEY lives only here (never in the website's HTML/JS).

const express = require("express");
const cors = require("cors");
require("dotenv").config();

const app = express();
app.use(express.json());

// --- CORS ---
// For now this allows requests from any website. Once your client portal
// has a permanent URL, replace "*" below with that exact URL for safety,
// e.g. origin: "https://yourname.github.io"
app.use(cors({ origin: "*" }));

// --- Config (comes from environment variables, set in .env or your host's dashboard) ---
const CASHFREE_APP_ID = process.env.CASHFREE_APP_ID;
const CASHFREE_SECRET_KEY = process.env.CASHFREE_SECRET_KEY;
const CASHFREE_ENV = (process.env.CASHFREE_ENV || "SANDBOX").toUpperCase(); // "SANDBOX" or "PRODUCTION"
const RETURN_URL = process.env.RETURN_URL; // e.g. https://your-client-portal-url.com/client-portal.html

const CASHFREE_BASE =
  CASHFREE_ENV === "PRODUCTION"
    ? "https://api.cashfree.com/pg"
    : "https://sandbox.cashfree.com/pg";

if (!CASHFREE_APP_ID || !CASHFREE_SECRET_KEY) {
  console.warn(
    "WARNING: CASHFREE_APP_ID / CASHFREE_SECRET_KEY are not set. Set them in your .env file or hosting dashboard."
  );
}
if (!RETURN_URL) {
  console.warn(
    "WARNING: RETURN_URL is not set. Set it to the URL of your client-portal.html page."
  );
}

function cashfreeHeaders() {
  return {
    "Content-Type": "application/json",
    "x-client-id": CASHFREE_APP_ID,
    "x-client-secret": CASHFREE_SECRET_KEY,
    "x-api-version": "2023-08-01",
  };
}

// Health check - visit this URL in a browser to confirm the server is running
app.get("/", (req, res) => {
  res.send("Cashfree backend is running. Environment: " + CASHFREE_ENV);
});

// 1) Create an order. The client portal calls this right before showing checkout.
app.post("/create-order", async (req, res) => {
  try {
    const { projectId, amount, customerName, customerEmail, customerPhone } = req.body;

    if (!amount || Number(amount) <= 0) {
      return res.status(400).json({ error: "A valid amount is required." });
    }
    if (!projectId) {
      return res.status(400).json({ error: "projectId is required." });
    }

    // Cashfree requires a customer_id, customer_phone at minimum.
    const orderId = "order_" + projectId + "_" + Date.now();
    const customerId = "cust_" + projectId;

    const payload = {
      order_id: orderId,
      order_amount: Number(amount),
      order_currency: "INR",
      customer_details: {
        customer_id: customerId,
        customer_name: customerName || "Client",
        customer_email: customerEmail || "client@example.com",
        customer_phone: customerPhone || "9999999999",
      },
      order_meta: {
        // Cashfree will send the browser back here after payment,
        // with order_id filled in automatically.
        return_url: `${RETURN_URL}?order_id={order_id}&project_id=${encodeURIComponent(projectId)}`,
      },
    };

    const cfRes = await fetch(`${CASHFREE_BASE}/orders`, {
      method: "POST",
      headers: cashfreeHeaders(),
      body: JSON.stringify(payload),
    });

    const data = await cfRes.json();

    if (!cfRes.ok) {
      console.error("Cashfree create-order error:", data);
      return res.status(cfRes.status).json({ error: data.message || "Could not create order." });
    }

    // data.payment_session_id is what the frontend needs to open checkout.
    res.json({
      order_id: data.order_id,
      payment_session_id: data.payment_session_id,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error creating order." });
  }
});

// 2) Check an order's status. The client portal calls this after the customer
//    returns from Cashfree's checkout, to confirm the payment really went through.
app.get("/order-status/:orderId", async (req, res) => {
  try {
    const { orderId } = req.params;
    const cfRes = await fetch(`${CASHFREE_BASE}/orders/${encodeURIComponent(orderId)}`, {
      method: "GET",
      headers: cashfreeHeaders(),
    });
    const data = await cfRes.json();

    if (!cfRes.ok) {
      console.error("Cashfree order-status error:", data);
      return res.status(cfRes.status).json({ error: data.message || "Could not fetch order status." });
    }

    // order_status will be one of: ACTIVE, PAID, EXPIRED, TERMINATED, TERMINATION_REQUESTED
    res.json({
      order_id: data.order_id,
      order_status: data.order_status,
      order_amount: data.order_amount,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error fetching order status." });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Cashfree backend listening on port ${PORT} (${CASHFREE_ENV} mode)`);
});
