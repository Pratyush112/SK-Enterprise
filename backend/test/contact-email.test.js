import test from "node:test";
import assert from "node:assert/strict";
import { sendContactEmail } from "../services/contact-email.js";

const mail = {
    replyTo: "visitor@example.com",
    to: ["sales@example.com", "support@example.com"],
    subject: "Enquiry",
    text: "Example contact message",
    html: "<p>Example contact message</p>"
};
const brevoEnv = {
    CONTACT_EMAIL_PROVIDER: "brevo",
    CONTACT_EMAIL_FROM: "contact@example.com",
    BREVO_API_KEY: "fake-key"
};

test("keeps SMTP as the default and uses the authenticated address", async () => {
    let captured;
    await sendContactEmail(mail, {
        env: { EMAIL_USER: "sender@example.com", EMAIL_PASS: "fake-app-password" },
        createSmtpTransport: options => ({
            sendMail: async input => { captured = { options, input }; }
        })
    });
    assert.equal(captured.options.service, "gmail");
    assert.deepEqual(captured.input, { ...mail, from: "sender@example.com" });
});

test("sends with HTTPS using the configured sender and visitor reply-to", async () => {
    const out = await sendContactEmail(mail, {
        env: brevoEnv,
        createSmtpTransport: () => assert.fail("must not use SMTP"),
        fetchImpl: async (url, options) => {
            assert.equal(url, "https://api.brevo.com/v3/smtp/email");
            assert.equal(options.method, "POST");
            assert.equal(options.headers["api-key"], "fake-key");
            assert.deepEqual(JSON.parse(options.body), {
                sender: { email: brevoEnv.CONTACT_EMAIL_FROM, name: "SK Enterprise Website" },
                to: mail.to.map(email => ({ email })),
                replyTo: { email: mail.replyTo },
                subject: mail.subject, htmlContent: mail.html
            });
            assert.ok(options.signal);
            return { ok: true, json: async () => ({ messageId: "accepted-id" }) };
        }
    });
    assert.equal(out.messageId, "accepted-id");
});

test("fails without configured Brevo credentials, before any request", async () => {
    await assert.rejects(sendContactEmail(mail, {
        env: { ...brevoEnv, BREVO_API_KEY: "" },
        fetchImpl: () => assert.fail("must not send")
    }), { code: "CONTACT_BREVO_NOT_CONFIGURED" });
});

test("rejects provider errors and missing acceptance IDs", async () => {
    await assert.rejects(sendContactEmail(mail, {
        env: brevoEnv, fetchImpl: async () => ({ ok: false, status: 403 })
    }), { code: "CONTACT_BREVO_REJECTED", responseCode: 403 });
    await assert.rejects(sendContactEmail(mail, {
        env: brevoEnv, fetchImpl: async () => ({ ok: true, json: async () => ({}) })
    }), { code: "CONTACT_BREVO_NO_ID" });
});

test("does not silently fall back to SMTP for an unknown provider", async () => {
    await assert.rejects(sendContactEmail(mail, {
        env: { CONTACT_EMAIL_PROVIDER: "other" },
        createSmtpTransport: () => assert.fail("must not send through SMTP"),
        fetchImpl: () => assert.fail("must not send through HTTPS")
    }), { code: "CONTACT_EMAIL_PROVIDER_INVALID" });
});
