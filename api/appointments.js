
const ALLOWED_ORIGIN = "https://delightdentalcare.github.io";

function send(res, status, data) {
  return res.status(status).json(data);
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);

  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

function validTime(value) {
  return typeof value === "string" &&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export default async function handler(req, res) {
  const origin = req.headers.origin;

  // CORS: allow the official GitHub Pages website.
  if (origin === ALLOWED_ORIGIN) {
    res.setHeader("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }

  if (req.method === "OPTIONS") {
    if (origin && origin !== ALLOWED_ORIGIN) {
      return send(res, 403, { error: "Origin not allowed." });
    }

    return res.status(204).end();
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return send(res, 405, { error: "Method not allowed." });
  }

  if (origin && origin !== ALLOWED_ORIGIN) {
    return send(res, 403, { error: "Origin not allowed." });
  }

  // Read request data.
  let body = req.body;

  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return send(res, 400, { error: "Invalid request data." });
    }
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return send(res, 400, { error: "Invalid request data." });
  }

  // Basic honeypot protection.
  // The website form will later include a hidden "website" field.
  if (
    typeof body.website === "string" &&
    body.website.trim() !== ""
  ) {
    return send(res, 200, {
      success: true,
      message: "Your request has been received."
    });
  }

  // Collect and clean form values.
  const name = typeof body.name === "string"
    ? body.name.trim()
    : "";

  const email = typeof body.email === "string"
    ? body.email.trim().toLowerCase()
    : "";

  const phone = typeof body.phone === "string"
    ? body.phone.trim()
    : "";

  const date = typeof body.date === "string"
    ? body.date.trim()
    : "";

  const time = typeof body.time === "string"
    ? body.time.trim()
    : "";

  const message = typeof body.message === "string"
    ? body.message.trim()
    : "";

  // Validate patient information.
  if (
    name.length < 2 ||
    name.length > 100 ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    phone.length < 7 ||
    phone.length > 30 ||
    !validDate(date) ||
    !validTime(time) ||
    message.length > 2000
  ) {
    return send(res, 400, {
      error: "Please provide valid appointment information."
    });
  }

  // Prevent appointments for dates already past in Nigeria.
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());

  if (date < today) {
    return send(res, 400, {
      error: "Please select today or a future appointment date."
    });
  }

  // Read server-side Supabase environment variables.
  const supabaseUrl =
    process.env.DELIGHT_SUPABASE_URL ||
    process.env.SUPABASE_URL;

  const supabaseKey =
    process.env.DELIGHT_SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.DELIGHT_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    console.error("Missing Supabase server environment variables.");

    return send(res, 500, {
      error: "Appointment service is temporarily unavailable."
    });
  }

  try {
    // Save appointment in Supabase.
    const response = await fetch(
      `${supabaseUrl.replace(/\/$/, "")}/rest/v1/appointments`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": supabaseKey,
          "Authorization": `Bearer ${supabaseKey}`,
          "Prefer": "return=minimal"
        },
        body: JSON.stringify({
          name: name,
          email: email,
          phone: phone,
          appointment_date: date,
          appointment_time: time,
          message: message || null,
          status: "pending"
        })
      }
    );

    if (!response.ok) {
      const errorDetails = await response.text();

      console.error(
        "Supabase insert failed:",
        response.status,
        errorDetails
      );

      return send(res, 502, {
        error: "We could not save your request. Please try again."
      });
    }

    // Database save succeeded.
    return send(res, 201, {
      success: true,
      message:
        "Your appointment request has been received. The clinic will contact you to confirm availability."
    });

  } catch (error) {
    console.error("Appointment API error:", error);

    return send(res, 500, {
      error: "Service temporarily unavailable. Please try again later."
    });
  }
}
