const { app } = require("@azure/functions");

const MAX_HOSTNAMES = 20;
const ALLOWED_HOSTNAME = /^[A-Za-z0-9._-]{1,253}$/;

function jsonResponse(status, body) {
  return {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    },
    jsonBody: body
  };
}

function decodeClientPrincipal(encodedHeader) {
  if (!encodedHeader) {
    return null;
  }

  try {
    const decoded = Buffer.from(encodedHeader, "base64").toString("utf8");
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

function normalizeHostnames(values) {
  const normalized = values
    .filter((value) => typeof value === "string")
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean);

  return [...new Set(normalized)];
}

function validatePayload(body) {
  if (!body || typeof body !== "object") {
    return "Request body must be a JSON object.";
  }

  if (!Array.isArray(body.hostnames)) {
    return "hostnames must be an array.";
  }

  const hostnames = normalizeHostnames(body.hostnames);

  if (hostnames.length < 1 || hostnames.length > MAX_HOSTNAMES) {
    return `Provide between 1 and ${MAX_HOSTNAMES} unique hostnames.`;
  }

  const invalid = hostnames.find((hostname) => !ALLOWED_HOSTNAME.test(hostname));
  if (invalid) {
    return `Invalid hostname: ${invalid}.`;
  }

  for (const requiredField of [
    "startDateTime",
    "endDateTime",
    "timeZone",
    "changeNumber",
    "reason"
  ]) {
    if (typeof body[requiredField] !== "string" || !body[requiredField].trim()) {
      return `${requiredField} is required.`;
    }
  }

  if (body.changeNumber.length > 80) {
    return "changeNumber must not exceed 80 characters.";
  }

  if (body.reason.length > 500) {
    return "reason must not exceed 500 characters.";
  }

  return "";
}

app.http("submitSuppression", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "submitSuppression",
  handler: async (request, context) => {
    const principal = decodeClientPrincipal(
      request.headers.get("x-ms-client-principal")
    );

    if (!principal) {
      return jsonResponse(401, {
        success: false,
        status: "Unauthorized",
        message: "A signed-in Static Web Apps user is required."
      });
    }

    const allowedRole = process.env.ALLOWED_ROLE || "wintel_requester";
    const roles = Array.isArray(principal.userRoles) ? principal.userRoles : [];

    if (!roles.includes(allowedRole)) {
      return jsonResponse(403, {
        success: false,
        status: "Forbidden",
        message: `The user does not have the required role: ${allowedRole}.`
      });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse(400, {
        success: false,
        status: "InvalidJson",
        message: "The request body is not valid JSON."
      });
    }

    const validationError = validatePayload(body);
    if (validationError) {
      return jsonResponse(400, {
        success: false,
        status: "InvalidRequest",
        message: validationError
      });
    }

    const callbackUrl = process.env.LOGIC_APP_CALLBACK_URL;
    if (!callbackUrl) {
      context.error("LOGIC_APP_CALLBACK_URL is not configured.");
      return jsonResponse(500, {
        success: false,
        status: "ConfigurationError",
        message: "The portal API is not connected to the Logic App."
      });
    }

    const logicAppPayload = {
      hostnames: normalizeHostnames(body.hostnames),
      startDateTime: body.startDateTime.trim(),
      endDateTime: body.endDateTime.trim(),
      timeZone: body.timeZone.trim(),
      changeNumber: body.changeNumber.trim(),
      reason: body.reason.trim(),
      environment:
        typeof body.environment === "string" ? body.environment.trim() : "",
      requesterName: principal.userDetails,
      requesterUserName: principal.userDetails,
      requesterUserId: principal.userId
    };

    context.log(
      `Submitting request for ${logicAppPayload.hostnames.length} hostname(s) by user ${principal.userId}.`
    );

    let logicAppResponse;
    try {
      logicAppResponse = await fetch(callbackUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify(logicAppPayload),
        signal: AbortSignal.timeout(230000)
      });
    } catch (error) {
      context.error("Logic App request failed.", error);
      return jsonResponse(502, {
        success: false,
        status: "LogicAppUnavailable",
        message: "The Logic App could not be reached.",
        details: error.message
      });
    }

    const responseText = await logicAppResponse.text();
    let responseBody;

    try {
      responseBody = responseText ? JSON.parse(responseText) : {};
    } catch {
      responseBody = {
        success: false,
        status: "InvalidLogicAppResponse",
        message: responseText || "The Logic App returned no response body."
      };
    }

    // Preserve 200, 207, 400, 404, 409, or 500 responses from the Logic App.
    return jsonResponse(logicAppResponse.status, responseBody);
  }
});
