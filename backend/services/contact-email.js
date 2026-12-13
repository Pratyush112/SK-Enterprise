export async function sendContactEmail(
    mail,
    { env = process.env, createSmtpTransport, fetchImpl = globalThis.fetch } = {}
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

    if (provider !== "resend") {
        throw Object.assign(new Error("Unknown contact email provider"), {
            code: "CONTACT_EMAIL_PROVIDER_INVALID"
        });
    }

    const apiKey = env.RESEND_API_KEY?.trim();
    const from = env.CONTACT_EMAIL_FROM?.trim();
    if (!apiKey || !from) {
        throw Object.assign(new Error("Resend sender or API key is not configured"), {
            code: "CONTACT_RESEND_NOT_CONFIGURED"
        });
    }

    const response = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            from,
            to: mail.to,
            reply_to: mail.replyTo,
            subject: mail.subject,
            text: mail.text,
            html: mail.html
        }),
        signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
        throw Object.assign(new Error("Contact email provider rejected the request"), {
            code: "CONTACT_RESEND_REJECTED",
            responseCode: response.status
        });
    }
    const result = await response.json();
    if (typeof result.id !== "string" || !result.id) {
        throw Object.assign(new Error("Contact email provider did not confirm acceptance"), {
            code: "CONTACT_RESEND_NO_ID"
        });
    }
    return result;
}
