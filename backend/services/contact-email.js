export async function sendContactEmail(
    mail,
    { env = process.env, createSmtpTransport, composeMime, fetchImpl = globalThis.fetch } = {}
) {
    const provider = (env.CONTACT_EMAIL_PROVIDER || "smtp").trim().toLowerCase();

    if (provider === "smtp") {
        const user = env.EMAIL_USER?.trim();
        const pass = env.EMAIL_PASS;
        if (!user || !pass) {
            throw Object.assign(new Error("SMTP credentials are not configured"), {
                code: "CONTACT_SMTP_NOT_CONFIGURED"
            });
        }
        const transport = createSmtpTransport({ service: "gmail", auth: { user, pass } });
        return transport.sendMail({ ...mail, from: user });
    }

    if (provider !== "gmail-api") {
        throw Object.assign(new Error("Unknown contact email provider"), {
            code: "CONTACT_EMAIL_PROVIDER_INVALID"
        });
    }

    const from = env.CONTACT_EMAIL_FROM?.trim();
    const clientId = env.GMAIL_CLIENT_ID?.trim();
    const clientSecret = env.GMAIL_CLIENT_SECRET?.trim();
    const refreshToken = env.GMAIL_REFRESH_TOKEN?.trim();
    if (!from || !clientId || !clientSecret || !refreshToken) {
        throw Object.assign(new Error("Gmail API sender or OAuth credentials are not configured"), {
            code: "CONTACT_GMAIL_NOT_CONFIGURED"
        });
    }

    const tokenResponse = await fetchImpl("https://oauth2.googleapis.com/token", {
        method: "POST",
        body: new URLSearchParams({
            grant_type: "refresh_token",
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: refreshToken
        }),
        signal: AbortSignal.timeout(10000)
    });
    if (!tokenResponse.ok) {
        throw Object.assign(new Error("Google rejected the OAuth refresh"), {
            code: "CONTACT_GMAIL_OAUTH_REJECTED",
            responseCode: tokenResponse.status
        });
    }
    const token = await tokenResponse.json();
    if (typeof token?.access_token !== "string" || !token.access_token.trim()) {
        throw Object.assign(new Error("Google did not issue an access token"), {
            code: "CONTACT_GMAIL_NO_ACCESS_TOKEN"
        });
    }

    const mime = await composeMime({ ...mail, from });
    const response = await fetchImpl("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token.access_token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ raw: mime.toString("base64url") }),
        signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
        throw Object.assign(new Error("Gmail rejected the message"), {
            code: "CONTACT_GMAIL_SEND_REJECTED",
            responseCode: response.status
        });
    }
    const result = await response.json();
    if (typeof result?.id !== "string" || !result.id.trim()) {
        throw Object.assign(new Error("Gmail did not confirm acceptance"), {
            code: "CONTACT_GMAIL_NO_ID"
        });
    }
    return result;
}
