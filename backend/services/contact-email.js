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

    if (provider !== "brevo") {
        throw Object.assign(new Error("Unknown contact email provider"), {
            code: "CONTACT_EMAIL_PROVIDER_INVALID"
        });
    }

    const apiKey = env.BREVO_API_KEY?.trim();
    const from = env.CONTACT_EMAIL_FROM?.trim();
    if (!apiKey || !from) {
        throw Object.assign(new Error("Brevo sender or API key is not configured"), {
            code: "CONTACT_BREVO_NOT_CONFIGURED"
        });
    }

    const response = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
            "api-key": apiKey,
            Accept: "application/json",
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            sender: { email: from, name: "SK Enterprise Website" },
            to: mail.to.map(email => ({ email })),
            replyTo: { email: mail.replyTo },
            subject: mail.subject,
            htmlContent: mail.html
        }),
        signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
        throw Object.assign(new Error("Contact email provider rejected the request"), {
            code: "CONTACT_BREVO_REJECTED",
            responseCode: response.status
        });
    }
    const result = await response.json();
    if (typeof result?.messageId !== "string" || !result.messageId.trim()) {
        throw Object.assign(new Error("Contact email provider did not confirm acceptance"), {
            code: "CONTACT_BREVO_NO_ID"
        });
    }
    return result;
}
