
const ALLOWED_ORIGINS = new Set([
  "https://delightdentalcare.github.io",
  "https://delight-plum.vercel.app"
]);

function send(res, status, data) {
  return res.status(status).json(data);
}

function validDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function validTime(value) {
  return (
    typeof value === "string" &&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
  );
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

async function sendClinicEmail(appointment) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  const to = process.env.RESEND_TO_EMAIL;

  if (!apiKey || !from || !to) {
    console.error("Resend configuration is incomplete.");
    return false;
  }

  const name = escapeHtml(appointment.name);
  const email = escapeHtml(appointment.email);
  const phone = escapeHtml(appointment.phone);
  const date = escapeHtml(appointment.date);
  const time = escapeHtml(appointment.time);
  const message = escapeHtml(
    appointment.message || "No additional message."
  );

  const html = `
    <h2>New Appointment Request</h2>
    <p><strong>Clinic:</strong> DELIGHT DENTAL CARE</p>
    <hr>
    <p><strong>Patient name:</strong> ${name}</p>
    <p><strong>Email:</strong> ${email}</p>
    <p><strong>Phone:</strong> ${phone}</p>
    <p><strong>Requested date:</strong> ${date}</p>
    <p><strong>Requested time:</strong> ${time}</p>
    <p><strong>Message:</strong> ${message}</p>
    <hr>
    <p>Status: Pending confirmation</p>
  `;

  const text = [
    "NEW APPOINTMENT REQUEST",
    "DELIGHT DENTAL CARE",
    "",
    `Patient: ${appointment.name}`,
    `Email: ${appointment.email}`,
    `Phone: ${appointment.phone}`,
    `Date: ${appointment.date}`,
    `Time: ${appointment.time}`,
    `Message: ${appointment.message || "No additional message."}`,
    "",
    "Status: Pending confirmation"
  ].join("\n");

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: "New Appointment Request - Delight Dental Care",
        html,
        text
      })
    });

    if (!response.ok) {
      console.error(
        "Resend email failed with status:",
        response.status
      );
      return false;
    }

    return true;
  } catch (error) {
    console.error("Resend request failed:", error.message);
    return false;
  }
}

export default async function handler(req, res) {
  const origin = req.headers.origin;

  // CORS: allow only the two approved website origins.
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader(
      "Access-Control-Allow-Methods",
      "POST, OPTIONS"
    );
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type"
    );
  }

  // Handle browser preflight requests.
  if (req.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return send(res, 403, {
        error: "Origin not allowed."
      });
    }

    return res.status(204).end();
  }

  // Only POST requests are accepted.
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");

    return send(res, 405, {
      error: "Method not allowed."
    });
  }

  // Reject requests from unapproved browser origins.
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return send(res, 403, {
      error: "Origin not allowed."
    });
  }

  let body = req.body;

  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return send(res, 400, {
        error: "Invalid request data."
      });
    }
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return send(res, 400, {
      error: "Invalid request data."
    });
  }

  // Quietly ignore automated form submissions.
  if (
    typeof body.website === "string" &&
    body.website.trim() !== ""
  ) {
    return send(res, 200, {
      success: true,
      message: "Your request has been received."
    });
  }

  const name =
    typeof body.name === "string"
      ? body.name.trim()
      : "";

  const email =
    typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : "";

  const phone =
    typeof body.phone === "string"
      ? body.phone.trim()
      : "";

  const date =
    typeof body.date === "string"
      ? body.date.trim()
      : "";

  const time =
    typeof body.time === "string"
      ? body.time.trim()
      : "";

  const message =
    typeof body.message === "string"
      ? body.message.trim()
      : "";

  // Validate appointment information.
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

  // Prevent appointments for dates that have already passed.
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

  // Supabase configuration.
  const supabaseUrl =
    process.env.DELIGHT_SUPABASE_URL ||
    process.env.SUPABASE_URL;

  const supabaseKey =
    process.env.DELIGHT_SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.DELIGHT_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    console.error(
      "Missing Supabase server environment variables."
    );

    return send(res, 500, {
      error: "Appointment service is temporarily unavailable."
    });
  }

  try {
    // Save the appointment in Supabase first.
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
          name,
          email,
          phone,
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

    // Send the clinic notification after a successful database save.
    const notificationSent = await sendClinicEmail({
      name,
      email,
      phone,
      date,
      time,
      message
    });

    if (!notificationSent) {
      console.error(
        "Appointment saved, but clinic email notification failed."
      );
    }

    return send(res, 201, {
      success: true,
      message:
        "Your appointment request has been received. The clinic will contact you to confirm availability.",
      notificationSent
    });

  } catch (error) {
    console.error(
      "Appointment API error:",
      error.message
    );

    return send(res, 500, {
      error: "Service temporarily unavailable. Please try again later."
    });
  }
}
