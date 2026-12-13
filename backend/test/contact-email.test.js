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
const resendEnv = {
    CONTACT_EMAIL_PROVIDER: "resend",
    CONTACT_EMAIL_FROM: "Website <contact@example.com>",
    RESEND_API_KEY: "fake-key"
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
        env: resendEnv,
        createSmtpTransport: () => assert.fail("must not use SMTP"),
        fetchImpl: async (url, options) => {
            assert.equal(url, "https://api.resend.com/emails");
            assert.equal(options.method, "POST");
            assert.equal(options.headers.Authorization, "Bearer fake-key");
            assert.deepEqual(JSON.parse(options.body), {
                from: resendEnv.CONTACT_EMAIL_FROM, to: mail.to,
                reply_to: mail.replyTo, subject: mail.subject, text: mail.text, html: mail.html
            });
            assert.ok(options.signal);
            return { ok: true, json: async () => ({ id: "accepted-id" }) };
        }
    });
    assert.equal(out.id, "accepted-id");
});

test("fails without configured Resend credentials, before any request", async () => {
    await assert.rejects(sendContactEmail(mail, {
        env: { ...resendEnv, RESEND_API_KEY: "" },
        fetchImpl: () => assert.fail("must not send")
    }), { code: "CONTACT_RESEND_NOT_CONFIGURED" });
});

test("rejects provider errors and missing acceptance IDs", async () => {
    await assert.rejects(sendContactEmail(mail, {
        env: resendEnv, fetchImpl: async () => ({ ok: false, status: 403 })
    }), { code: "CONTACT_RESEND_REJECTED", responseCode: 403 });
    await assert.rejects(sendContactEmail(mail, {
        env: resendEnv, fetchImpl: async () => ({ ok: true, json: async () => ({}) })
    }), { code: "CONTACT_RESEND_NO_ID" });
});
