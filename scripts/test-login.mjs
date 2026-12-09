import assert from "node:assert/strict";

export async function loginForTest(base, credentials) {
  assert.equal(process.env.ALLOW_TEST_DATA, "1");
  assert.equal(
    base,
    "http://127.0.0.1:18080",
    "Use only the isolated test environment",
  );
  async function post(path, body, token) {
    const response = await fetch(base + "/api" + path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(
      response.status,
      200,
      path + " " + response.status + " " + data.error,
    );
    return data;
  }
  let result = await post("/auth/login", credentials);
  if (result.must_change_password) {
    const password = credentials.password.slice(0, 120) + "!Changed";
    result = await post(
      "/auth/password",
      { current_password: credentials.password, new_password: password },
      result.token,
    );
    credentials.password = password;
  }
  return result.token;
}
