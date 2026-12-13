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
const gmailEnv = {
    CONTACT_EMAIL_PROVIDER: "gmail-api",
    CONTACT_EMAIL_FROM: "sender@example.com",
    GMAIL_CLIENT_ID: "test-client",
    GMAIL_CLIENT_SECRET: "test-secret",
    GMAIL_REFRESH_TOKEN: "test-refresh"
};

test("keeps SMTP as the default until the approved rollout", async () => {
    let captured;
    await sendContactEmail(mail, {
        env: { EMAIL_USER: "sender@example.com", EMAIL_PASS: "test-password" },
        createSmtpTransport: options => ({
            sendMail: async input => { captured = { options, input }; }
        })
    });
    assert.equal(captured.options.service, "gmail");
    assert.deepEqual(captured.input, { ...mail, from: "sender@example.com" });
});

test("requests an access token then sends base64url MIME while preserving the visitor Reply-To", async () => {
    const mime = Buffer.from("From: sender@example.com\r\nReply-To: visitor@example.com\r\n\r\nEnquiry");
    const urls = [];
    const result = await sendContactEmail(mail, {
        env: gmailEnv,
        createSmtpTransport: () => assert.fail("must not use SMTP"),
        composeMime: async options => {
            assert.deepEqual(options, { ...mail, from: "sender@example.com" });
            return mime;
        },
        fetchImpl: async (url, options) => {
            urls.push(url);
            assert.equal(options.method, "POST");
            assert.ok(options.signal);
            if (urls.length === 1) {
                assert.deepEqual(Object.fromEntries(options.body), {
                    grant_type: "refresh_token", client_id: "test-client",
                    client_secret: "test-secret", refresh_token: "test-refresh"
                });
                return { ok: true, json: async () => ({ access_token: "test-token" }) };
            }
            assert.equal(options.headers.Authorization, "Bearer test-token");
            assert.deepEqual(Buffer.from(JSON.parse(options.body).raw, "base64url"), mime);
            return { ok: true, json: async () => ({ id: "accepted-id" }) };
        }
    });
    assert.deepEqual(urls, [
        "https://oauth2.googleapis.com/token",
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
    ]);
    assert.equal(result.id, "accepted-id");
});

test("fails before contacting Google when credentials are missing", async () => {
    await assert.rejects(sendContactEmail(mail, {
        env: { ...gmailEnv, GMAIL_REFRESH_TOKEN: "" },
        fetchImpl: () => assert.fail("must not call Google")
    }), { code: "CONTACT_GMAIL_NOT_CONFIGURED" });
});

test("stops after a rejected refresh or missing access token", async () => {
    for (const [reply, expected] of [
        [{ ok: false, status: 400 }, { code: "CONTACT_GMAIL_OAUTH_REJECTED", responseCode: 400 }],
        [{ ok: true, json: async () => ({}) }, { code: "CONTACT_GMAIL_NO_ACCESS_TOKEN" }]
    ]) {
        let calls = 0;
        await assert.rejects(sendContactEmail(mail, {
            env: gmailEnv, composeMime: () => assert.fail("must not compose"),
            fetchImpl: async () => { calls++; return reply; }
        }), expected);
        assert.equal(calls, 1);
    }
});

test("does not report success for a rejected send or missing Gmail message ID", async () => {
    for (const [reply, expected] of [
        [{ ok: false, status: 403 }, { code: "CONTACT_GMAIL_SEND_REJECTED", responseCode: 403 }],
        [{ ok: true, json: async () => ({}) }, { code: "CONTACT_GMAIL_NO_ID" }]
    ]) {
        await assert.rejects(sendContactEmail(mail, {
            env: gmailEnv,
            composeMime: async () => Buffer.from("example message"),
            fetchImpl: async url => url.includes("oauth2.googleapis.com")
                ? { ok: true, json: async () => ({ access_token: "test-token" }) }
                : reply
        }), expected);
    }
});

test("does not fall back to SMTP for an unknown provider", async () => {
    await assert.rejects(sendContactEmail(mail, {
        env: { CONTACT_EMAIL_PROVIDER: "other" },
        createSmtpTransport: () => assert.fail("must not send through SMTP"),
        fetchImpl: () => assert.fail("must not send through HTTPS")
    }), { code: "CONTACT_EMAIL_PROVIDER_INVALID" });
});
