const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const fixtures = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, "..", "contracts", "payment-api-fixtures.json"),
    "utf8"
  )
);

const { PiaxisClient, generatePkcePair, verifyWebhookSignature } = require(path.resolve(
  __dirname,
  "..",
  ".contract-test-build",
  "src",
  "index.js"
));

function createMockFetch(responses, calls) {
  return async (url, init = {}) => {
    const headers = Object.fromEntries(new Headers(init.headers ?? {}).entries());
    calls.push({
      url: String(url),
      method: init.method ?? "GET",
      headers,
      body: init.body
        ? headers["content-type"] === "application/x-www-form-urlencoded"
          ? Object.fromEntries(new URLSearchParams(String(init.body)).entries())
          : JSON.parse(String(init.body))
        : undefined,
    });

    const payload = responses.shift();
    if (!payload) {
      throw new Error(`No mock response queued for ${init.method ?? "GET"} ${url}`);
    }

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
}

test("auth helpers cover authorize and token exchange", async () => {
  const calls = [];
  const client = new PiaxisClient({
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: createMockFetch(
      [fixtures.authorize_test.response, fixtures.token.response],
      calls
    ),
  });

  const authorizeUrl = client.buildAuthorizeUrl({
    merchantId: "merchant-123",
    externalUserId: "external-user-789",
    redirectUri: "https://merchant.example.com/oauth/callback",
    state: "state-123",
    codeChallenge: "challenge-abc",
    codeChallengeMethod: "S256",
  });

  assert.equal(
    authorizeUrl,
    "https://sandbox.api.gopiaxis.com/api/authorize?merchant_id=merchant-123&external_user_id=external-user-789&redirect_uri=https%3A%2F%2Fmerchant.example.com%2Foauth%2Fcallback&state=state-123&code_challenge=challenge-abc&code_challenge_method=S256"
  );

  const authorizeResponse = await client.authorizeTest({
    merchantId: "merchant-123",
    externalUserId: "external-user-789",
    redirectUri: "https://merchant.example.com/oauth/callback",
    state: "state-123",
    codeChallenge: "challenge-abc",
    codeChallengeMethod: "S256",
  });
  const tokenResponse = await client.exchangeToken({
    code: "auth-code-123",
    redirectUri: "https://merchant.example.com/oauth/callback",
    clientId: "client_123",
    clientSecret: "secret_456",
    codeVerifier: "verifier-789",
  });

  assert.equal(authorizeResponse.redirectUrl, fixtures.authorize_test.response.redirect_url);
  assert.equal(tokenResponse.accessToken, fixtures.token.response.access_token);

  const authorizeCall = calls[0];
  const authorizeUrlParsed = new URL(authorizeCall.url);
  assert.equal(authorizeCall.method, "GET");
  assert.equal(authorizeCall.headers["x-test-request"], "true");
  assert.equal(authorizeCall.headers["api-key"], undefined);
  assert.equal(authorizeUrlParsed.pathname, "/api/authorize");
  assert.equal(authorizeUrlParsed.searchParams.get("merchant_id"), "merchant-123");

  const tokenCall = calls[1];
  const tokenUrlParsed = new URL(tokenCall.url);
  assert.equal(tokenCall.method, "POST");
  assert.equal(tokenCall.headers["content-type"], "application/x-www-form-urlencoded");
  assert.equal(tokenCall.body.grant_type, "authorization_code");
  assert.equal(tokenCall.body.code_verifier, "verifier-789");
  assert.equal(tokenUrlParsed.pathname, "/api/token");
  assert.equal(tokenUrlParsed.searchParams.get("grant_type"), null);
  assert.equal(tokenUrlParsed.searchParams.get("client_id"), null);
});

test("auth helpers reject insecure redirect URIs", async () => {
  const client = new PiaxisClient({
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: createMockFetch([], []),
  });

  assert.throws(
    () =>
      client.buildAuthorizeUrl({
        merchantId: "merchant-123",
        externalUserId: "external-user-789",
        redirectUri: "http://merchant.example.com/oauth/callback",
      }),
    /redirectUri must use HTTPS unless targeting localhost\./
  );
});

test("OTP and direct payment helpers serialize requests and normalize responses", async () => {
  const calls = [];
  const client = new PiaxisClient({
    apiKey: "test_api_key",
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: createMockFetch(
      [
        fixtures.otp_request.response,
        fixtures.payment_create.response,
        fixtures.payment_details.response,
        fixtures.payment_list.response,
      ],
      calls
    ),
  });

  const otpResponse = await client.requestOtp({
    email: "buyer@example.com",
    phoneNumber: "+256700000000",
  });
  const paymentResponse = await client.createPayment(
    {
      amount: "15000",
      currency: "UGX",
      paymentMethod: "mtn",
      userInfo: {
        email: "buyer@example.com",
        phone_number: "+256700000000",
        otp: "123456",
      },
      customerPaysFees: true,
    },
    { mfaCode: "654321" }
  );
  const paymentDetails = await client.getPayment("pay_123");
  const paymentList = await client.listMerchantPayments({
    status: "pending",
    paymentMethod: "mtn",
    limit: 20,
    offset: 0,
  });

  assert.deepEqual(otpResponse.verificationMethods, {
    emailSent: true,
    phoneSent: true,
  });
  assert.equal(paymentResponse.paymentId, "pay_123");
  assert.equal(paymentDetails.paymentMethod, "mtn");
  assert.equal(paymentList.results[0].paymentId, "pay_123");

  assert.equal(calls[0].body.phone_number, "+256700000000");
  assert.equal(calls[0].headers["api-key"], "test_api_key");
  assert.equal(calls[0].headers["x-idempotency-key"], undefined);

  const paymentCall = calls[1];
  assert.equal(paymentCall.body.payment_method, "mtn");
  assert.equal(paymentCall.body.customer_pays_fees, true);
  assert.equal(paymentCall.body.mfa_code, "654321");
  assert.ok(paymentCall.headers["x-idempotency-key"]);
  assert.equal(calls[2].headers["x-idempotency-key"], undefined);
});

test("card checkouts send returnUrl and expose the hosted paymentUrl", async () => {
  const calls = [];
  const fixture = fixtures.payment_create_card;
  const client = new PiaxisClient({
    apiKey: "test_api_key",
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: createMockFetch([fixture.response], calls),
  });

  const payment = await client.createPayment({
    amount: fixture.request.amount,
    currency: fixture.request.currency,
    paymentMethod: "card",
    userInfo: fixture.request.user_info,
    returnUrl: fixture.request.return_url,
  });

  assert.deepEqual(calls[0].body, fixture.request);
  assert.equal(payment.paymentId, "pay_card_123");
  assert.equal(payment.paymentUrl, "https://checkout.example.test/opaque-token");
});

test("card appearance is nested on the wire and preserves explicit false", async () => {
  const calls = [];
  const { request, response } = fixtures.payment_create_card;
  const client = new PiaxisClient({
    apiKey: "test_api_key",
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: createMockFetch([response], calls),
  });

  await client.createPayment({
    amount: request.amount,
    currency: request.currency,
    paymentMethod: "card",
    userInfo: request.user_info,
    returnUrl: request.return_url,
    checkout: {
      theme: "light",
      primaryColor: "#102938",
      backgroundColor: "#FEFDFC",
      buttonStyle: "square",
      showLogo: false,
      showSupport: true,
      description: "Invoice 82 & delivery",
    },
  });

  assert.deepEqual(calls[0].body, { ...request, checkout: fixtures.card_checkout_override });
  assert.ok(calls[0].headers["x-idempotency-key"]);
});

test("unknown checkout keys reject before a card request is dispatched", async () => {
  const calls = [];
  const { request, response } = fixtures.payment_create_card;
  const client = new PiaxisClient({
    apiKey: "test_api_key",
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: createMockFetch([response], calls),
  });

  await assert.rejects(client.createPayment({
    amount: request.amount,
    currency: request.currency,
    paymentMethod: "card",
    userInfo: request.user_info,
    checkout: { theme: "light", logoUrl: "https://other.example/logo.png" },
  }), /checkout|logoUrl/i);
  assert.equal(calls.length, 0);
});

test("money-moving POST helpers generate idempotency keys and preserve caller keys", async () => {
  const calls = [];
  const client = new PiaxisClient({
    apiKey: "test_api_key",
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: createMockFetch([fixtures.payment_create.response], calls),
  });

  await client.createPayment(
    {
      amount: "15000",
      currency: "UGX",
      paymentMethod: "mtn",
      userInfo: { phone_number: "+256700000000" },
    },
    { requestOptions: { headers: { "X-Idempotency-Key": "merchant-key-123" } } }
  );

  assert.equal(calls[0].headers["x-idempotency-key"], "merchant-key-123");
});

test("escrow helpers cover create, read, status, fulfillment, release, reverse, and dispute", async () => {
  const calls = [];
  const client = new PiaxisClient({
    apiKey: "test_api_key",
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: createMockFetch(
      [
        fixtures.escrow_create.response,
        fixtures.escrow_create.response,
        fixtures.escrow_status.response,
        fixtures.escrow_release.response,
        fixtures.escrow_fulfill_term.response,
        fixtures.escrow_reverse.response,
        fixtures.escrow_dispute.response,
      ],
      calls
    ),
  });

  const createdEscrow = await client.createEscrow({
    receiverId: "22222222-2222-2222-2222-222222222222",
    amount: "50000",
    currencyCode: "UGX",
    paymentMethod: "mtn",
    externalOrderId: "order-789",
    metadata: { channel: "marketplace" },
    allocations: [
      {
        allocationKey: "seller-alpha",
        amount: "20000",
        sellerReference: "seller-001",
        description: "Alpha seller settlement",
        metadata: { sku: "SKU-ALPHA" },
      },
      {
        allocationKey: "seller-beta",
        amount: "30000",
        sellerReference: "seller-002",
        description: "Beta seller settlement",
      },
    ],
    userInfo: {
      email: "buyer@example.com",
      phone_number: "+256700000000",
      otp: "123456",
    },
    terms: [{ type: "manual_release", data: {} }],
  });
  const fetchedEscrow = await client.getEscrow(createdEscrow.id);
  const escrowStatus = await client.getEscrowStatus(createdEscrow.id);
  const releaseResponse = await client.releaseEscrow(createdEscrow.id, {
    amount: "20000",
    allocationKeys: ["seller-alpha"],
    force: true,
    reason: "Manual merchant release",
  });
  const fulfillResponse = await client.fulfillEscrowTerm(
    createdEscrow.id,
    "33333333-3333-3333-3333-333333333333",
    {
      termType: "meeting_delivery",
      data: {
        buyer_latitude: 0.312,
        buyer_longitude: 32.582,
        device_info: { platform: "web" },
      },
    }
  );
  const reverseResponse = await client.reverseEscrow(createdEscrow.id, {
    reason: "Buyer cancelled order",
    amount: "30000",
    allocationKeys: ["seller-beta"],
  });
  const disputeResponse = await client.disputeEscrow(createdEscrow.id, {
    reason: "Goods not delivered",
    initiatorRole: "sender",
  });

  assert.equal(fetchedEscrow.currencyCode, "UGX");
  assert.equal(fetchedEscrow.balanceEscrowIn, "50000.00");
  assert.equal(fetchedEscrow.allocations[0].allocationKey, "seller-alpha");
  assert.equal(fetchedEscrow.allocationSummary.pendingCount, 2);
  assert.equal(escrowStatus.buyerInfo.phoneNumber, "+256700000000");
  assert.equal(releaseResponse.escrowId, createdEscrow.id);
  assert.equal(releaseResponse.amount, "20000.00");
  assert.deepEqual(releaseResponse.allocationKeys, ["seller-alpha"]);
  assert.equal(fulfillResponse.requiresOtherParty, true);
  assert.equal(reverseResponse.status, "reversed");
  assert.deepEqual(reverseResponse.allocationKeys, ["seller-beta"]);
  assert.equal(disputeResponse.initiatorRole, "sender");

  assert.deepEqual(calls[0].body, {
    receiver_id: "22222222-2222-2222-2222-222222222222",
    amount: "50000",
    currency_code: "UGX",
    payment_method: "mtn",
    terms: [{ type: "manual_release", data: {} }],
    external_order_id: "order-789",
    allocations: [
      {
        allocation_key: "seller-alpha",
        amount: "20000",
        seller_reference: "seller-001",
        description: "Alpha seller settlement",
        metadata: { sku: "SKU-ALPHA" },
      },
      {
        allocation_key: "seller-beta",
        amount: "30000",
        seller_reference: "seller-002",
        description: "Beta seller settlement",
      },
    ],
    metadata: { channel: "marketplace" },
    user_info: {
      email: "buyer@example.com",
      phone_number: "+256700000000",
      otp: "123456",
    },
  });
  assert.equal(calls[3].body.amount, "20000");
  assert.deepEqual(calls[3].body.allocation_keys, ["seller-alpha"]);
  assert.equal(calls[4].body.term_type, "meeting_delivery");
  assert.equal(calls[5].body.amount, "30000");
  assert.deepEqual(calls[5].body.allocation_keys, ["seller-beta"]);
  assert.equal(calls[6].body.initiator_role, "sender");
  assert.ok(calls[0].headers["x-idempotency-key"]);
  assert.equal(calls[1].headers["x-idempotency-key"], undefined);
  assert.equal(calls[2].headers["x-idempotency-key"], undefined);
  assert.ok(calls[3].headers["x-idempotency-key"]);
  assert.ok(calls[4].headers["x-idempotency-key"]);
  assert.ok(calls[5].headers["x-idempotency-key"]);
  assert.equal(calls[6].headers["x-idempotency-key"], undefined);
});

test("disbursement helpers cover create, detail, list, and cancel", async () => {
  const calls = [];
  const client = new PiaxisClient({
    apiKey: "test_api_key",
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: createMockFetch(
      [
        fixtures.disbursement_create.response,
        fixtures.disbursement_detail.response,
        fixtures.disbursement_list.response,
        fixtures.disbursement_cancel.response,
      ],
      calls
    ),
  });

  const disbursement = await client.disburse({
    currency: "UGX",
    paymentMethod: "airtel",
    description: "Weekly supplier payout",
    recipients: [
      {
        recipientId: "recipient-001",
        amount: "100000",
        reference: "supplier-001",
      },
      {
        phoneNumber: "+256711111111",
        amount: "50000",
        reference: "supplier-002",
      },
    ],
  });
  const detail = await client.getDisbursement(disbursement.disbursementId);
  const list = await client.listDisbursements({ status: "pending", limit: 20, offset: 0 });
  const cancelled = await client.cancelDisbursement(disbursement.disbursementId, {
    reason: "Merchant cancelled batch",
  });

  assert.equal(detail.paymentMethod, "airtel");
  assert.equal(list.results[0].disbursementId, disbursement.disbursementId);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(calls[0].body.recipients[1].phone_number, "+256711111111");
  assert.ok(calls[0].headers["x-idempotency-key"]);
  assert.equal(calls[1].headers["x-idempotency-key"], undefined);
  assert.equal(calls[2].headers["x-idempotency-key"], undefined);
  assert.ok(calls[3].headers["x-idempotency-key"]);
});

test("respondAsync escrows send Prefer, accept the 202 pending body, and leave funded escrows unchanged", async () => {
  const pending = fixtures.escrow_create_pending;
  const calls = [];
  const bodies = [
    pending.response,
    pending.response,
    pending.response,
    fixtures.escrow_create.response,
    fixtures.escrow_status.response,
  ];
  // The first reply is the API's 202 + Preference-Applied; the rest are plain 200s.
  const replies = [{ status: pending.status, headers: pending.response_headers }];
  const recordingFetch = createMockFetch(bodies, calls);
  const client = new PiaxisClient({
    apiKey: "test_api_key",
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: async (url, init) => {
      const recorded = await recordingFetch(url, init);
      const { status = 200, headers = {} } = replies.shift() ?? {};
      return new Response(await recorded.text(), {
        status,
        headers: { "content-type": "application/json", ...headers },
      });
    },
  });
  const input = {
    receiverId: "22222222-2222-2222-2222-222222222222",
    amount: "50000",
    currencyCode: "UGX",
    paymentMethod: "mtn",
    metadata: { channel: "marketplace" },
    userInfo: { phone_number: "+256700000000" },
    terms: [{ type: "manual_release", data: {} }],
  };

  const created = await client.createEscrow(
    { ...input, respondAsync: true },
    { headers: { "X-Idempotency-Key": "merchant-escrow-key-1" } }
  );
  const fetched = await client.getEscrow(created.id);
  const status = await client.getEscrowStatus(created.id);
  const funded = await client.createEscrow(input);
  const fundedStatus = await client.getEscrowStatus(funded.id);

  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers.prefer, "respond-async");
  assert.equal(calls[0].headers["x-idempotency-key"], "merchant-escrow-key-1");
  assert.equal("respondAsync" in calls[0].body, false);
  assert.equal("respond_async" in calls[0].body, false);
  assert.equal(calls[0].body.receiver_id, input.receiverId);
  assert.equal(calls[3].headers.prefer, undefined);
  assert.deepEqual(calls[3].body, calls[0].body);

  for (const escrow of [created, fetched]) {
    assert.equal(escrow.id, pending.response.id);
    assert.equal(escrow.status, "pending_payment");
    assert.equal(escrow.funded, false);
    assert.equal(escrow.message, pending.response.message);
    assert.equal(escrow.currencyCode, "UGX");
    assert.equal(escrow.amount, "50000.00");
  }
  assert.equal(status.escrowId, pending.response.id);
  assert.equal(status.status, "pending_payment");
  assert.equal(status.currency, "UGX");
  assert.equal(status.funded, false);
  assert.equal(status.message, pending.response.message);
  assert.equal(status.terms[0].termType, "manual_release");

  assert.equal(funded.status, "pending");
  assert.equal(funded.funded, undefined);
  assert.equal(funded.message, undefined);
  assert.equal(fundedStatus.funded, undefined);
  assert.equal(fundedStatus.message, undefined);
  assert.equal(fundedStatus.escrowId, fixtures.escrow_status.response.escrow_id);
});

test("escrow disbursement helpers cover create, detail, list, release, and cancel", async () => {
  const calls = [];
  const client = new PiaxisClient({
    apiKey: "test_api_key",
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: createMockFetch(
      [
        fixtures.escrow_disbursement_create.response,
        fixtures.escrow_disbursement_create.response,
        fixtures.escrow_disbursement_list.response,
        fixtures.escrow_disbursement_release.response,
        fixtures.escrow_disbursement_cancel.response,
      ],
      calls
    ),
  });

  const created = await client.escrowDisburse({
    currency: "UGX",
    paymentMethod: "mtn",
    description: "Courier escrow batch",
    userLocation: { latitude: 0.31, longitude: 32.58 },
    recipients: [
      {
        recipientId: "recipient-001",
        amount: "100000",
        reference: "courier-escrow-001",
        terms: [{ type: "manual_release", data: {} }],
      },
      {
        phoneNumber: "+256722222222",
        amount: "150000",
        reference: "courier-escrow-002",
        terms: [{ type: "manual_release", data: {} }],
      },
    ],
  });
  const detail = await client.getEscrowDisbursement(created.disbursementId);
  const list = await client.listEscrowDisbursements({ status: "pending", limit: 20, offset: 0 });
  const released = await client.releaseEscrowDisbursement(created.disbursementId, {
    force: true,
    reason: "Bulk release approved",
  });
  const cancelled = await client.cancelEscrowDisbursement(created.disbursementId, {
    reason: "Merchant cancelled batch",
  });

  assert.equal(detail.escrowItems[0].reference, "courier-escrow-001");
  assert.equal(list.results[0].status, "pending");
  assert.equal(released.releasedCount, 1);
  assert.equal(cancelled.cancellationReason, "Merchant cancelled batch");
  assert.equal(calls[0].body.user_location.latitude, 0.31);
  assert.ok(calls[0].headers["x-idempotency-key"]);
  assert.equal(calls[1].headers["x-idempotency-key"], undefined);
  assert.equal(calls[2].headers["x-idempotency-key"], undefined);
  assert.ok(calls[3].headers["x-idempotency-key"]);
  assert.ok(calls[4].headers["x-idempotency-key"]);
});

test("security helpers cover PKCE, signed webhooks, and HTTPS-only base URLs", async () => {
  const pair = generatePkcePair();
  assert.equal(pair.codeChallengeMethod, "S256");
  assert.ok(pair.codeVerifier);
  assert.ok(pair.codeChallenge);

  const crypto = require("node:crypto");
  const body = '{"event":"payment.succeeded"}';
  const timestamp = "1712345678";
  const legacySignature = crypto.createHmac("sha256", "secret").update(body).digest("hex");
  assert.equal(
    verifyWebhookSignature({
      rawBody: body,
      secret: "secret",
      signature: legacySignature,
    }),
    true
  );

  const v2Signature = crypto
    .createHmac("sha256", "secret")
    .update(`${timestamp}.${body}`)
    .digest("hex");
  assert.equal(
    verifyWebhookSignature({
      rawBody: body,
      secret: "secret",
      signatureV2: v2Signature,
      timestamp,
      toleranceSeconds: 10 ** 9,
    }),
    true
  );

  assert.throws(
    () =>
      new PiaxisClient({
        baseUrl: "http://api.example.com/api",
        fetch: createMockFetch([], []),
      }),
    /must use HTTPS/
  );
});


test("shopify helpers cover connect, disconnect, and session status", async () => {
  const calls = [];
  const client = new PiaxisClient({
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    apiKey: "key",
    fetch: createMockFetch(
      [
        {
          install_url: "https://demo.myshopify.com/admin/oauth/authorize?x=1",
          shop_domain: "demo.myshopify.com",
          payment_mode: "escrow",
        },
        { shop_domain: "demo.myshopify.com", status: "disabled" },
        {
          session_id: "s-1",
          status: "resolved",
          amount: "10000.00",
          currency: "UGX",
          store_name: "Demo Store",
          shop_domain: "demo.myshopify.com",
          test_mode: true,
          methods: ["mtn", "airtel"],
          reject_reason: null,
        },
      ],
      calls
    ),
  });

  const connect = await client.shopify.connect({
    storeId: "store-1",
    shopDomain: "demo.myshopify.com",
    paymentMode: "escrow",
  });
  assert.equal(connect.paymentMode, "escrow");
  assert.match(connect.installUrl, /admin\/oauth\/authorize/);
  assert.equal(calls[0].method, "POST");
  assert.match(calls[0].url, /\/platforms\/shopify\/connect$/);
  assert.equal(calls[0].body.shop_domain, "demo.myshopify.com");
  assert.equal(calls[0].body.payment_mode, "escrow");

  const disconnect = await client.shopify.disconnect("demo.myshopify.com");
  assert.equal(disconnect.status, "disabled");
  assert.equal(calls[1].method, "DELETE");
  assert.match(calls[1].url, /\/platforms\/shopify\/connect\/demo\.myshopify\.com$/);

  const session = await client.shopify.getSession("s-1");
  assert.equal(session.status, "resolved");
  assert.equal(session.amount, "10000.00");
  assert.deepEqual(session.methods, ["mtn", "airtel"]);
  assert.equal(session.rejectReason, null);
  assert.equal(calls[2].method, "GET");
  assert.match(calls[2].url, /\/platforms\/shopify\/sessions\/s-1$/);
});

test("request timeout still applies with a caller signal, and redirects cannot carry API keys", async () => {
  const { PiaxisHttpClient } = require(path.resolve(__dirname, "..", ".contract-test-build", "src", "http-client.js"));
  const caller = new AbortController();
  const client = new PiaxisHttpClient({
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    apiKey: "test-key",
    timeoutMs: 10,
    fetch: async (_url, init) => {
      assert.equal(init.redirect, "error");
      return new Promise((_, reject) => {
        init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      });
    },
  });
  await assert.rejects(client.get("/payments/one", undefined, { signal: caller.signal }), /timed out after 10ms/);
  assert.equal(caller.signal.aborted, false);
});

test("caller cancellation is preserved without being reported as a timeout", async () => {
  const { PiaxisHttpClient } = require(path.resolve(__dirname, "..", ".contract-test-build", "src", "http-client.js"));
  const caller = new AbortController();
  caller.abort();
  const client = new PiaxisHttpClient({
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: async (_url, init) => {
      init.signal.throwIfAborted();
      throw new Error("an aborted call should never reach the network");
    },
  });
  await assert.rejects(client.get("/payments/one", undefined, { signal: caller.signal }), { name: "AbortError" });
});

test("listTransactions calls GET /api/transactions with only the given filters", async () => {
  const calls = [];
  const client = new PiaxisClient({
    apiKey: "test_api_key",
    baseUrl: "https://sandbox.api.gopiaxis.com/api",
    fetch: createMockFetch(
      [
        fixtures.transaction_list.response,
        fixtures.transaction_list.response,
        fixtures.transaction_list.response,
      ],
      calls
    ),
  });

  const listing = await client.listTransactions({
    transactionType: "merchant_credit",
    status: "completed",
    currency: "UGX",
    fromDate: "2026-01-01T00:00:00Z",
    toDate: "2026-01-31T23:59:59Z",
    limit: 50,
    offset: 0,
  });
  await client.payments.listTransactions({ currency: "USD", limit: 10 });
  await client.listTransactions();

  const first = new URL(calls[0].url);
  assert.equal(calls[0].method, "GET");
  assert.equal(first.origin + first.pathname, "https://sandbox.api.gopiaxis.com/api/transactions");
  assert.deepEqual(Object.fromEntries(first.searchParams), {
    transaction_type: "merchant_credit",
    status: "completed",
    currency: "UGX",
    from_date: "2026-01-01T00:00:00Z",
    to_date: "2026-01-31T23:59:59Z",
    limit: "50",
    offset: "0",
  });
  assert.equal(calls[0].headers["api-key"], "test_api_key");
  assert.equal(calls[0].headers["x-idempotency-key"], undefined);
  // Undefined filters are omitted, not sent as "undefined".
  assert.deepEqual(Object.fromEntries(new URL(calls[1].url).searchParams), {
    currency: "USD",
    limit: "10",
  });
  assert.equal(new URL(calls[2].url).search, "");

  assert.equal(listing.total, 2);
  assert.equal(listing.offset, 0);
  assert.equal(listing.limit, 50);
  assert.equal(listing.results.length, 2);
  const [credit, disbursement] = listing.results;
  assert.deepEqual(credit, {
    transactionId: "0f6f2a4e-6a43-4a64-9a0e-2f0c9e1b7d11",
    transactionType: "merchant_credit",
    status: "completed",
    amount: "50000.00",
    netAmount: "48750.00",
    feeAmount: "1250.00",
    currency: "UGX",
    date: "2026-01-15T10:31:04Z",
    description: null,
    paymentMethod: "mtn",
    externalReference: "MTN-7781203",
    paymentId: "f530533e-3761-4cde-9c9d-88c5be6493bb",
    paymentRequestId: null,
    storeId: null,
  });
  assert.equal(disbursement.transactionType, "disbursement_sent");
  assert.equal(disbursement.netAmount, null);
  assert.equal(disbursement.feeAmount, null);
  assert.equal(disbursement.description, "Weekly supplier payout");
});
