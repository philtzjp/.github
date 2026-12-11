// App Store Connect API を呼び出すための共通処理。
//
// 必須の環境変数:
//   ASC_ISSUER_ID       App Store Connect API の Issuer ID
//   ASC_KEY_ID          App Store Connect API の Key ID
//   ASC_PRIVATE_KEY または ASC_PRIVATE_KEY_PATH のどちらか一方
//                       秘密鍵（.p8）の中身、またはそのファイルパス
import { appendFileSync, readFileSync } from "node:fs";
import { sign } from "node:crypto";

const API_BASE_URL = "https://api.appstoreconnect.apple.com";
const TOKEN_LIFETIME_SECONDS = 20 * 60;

export function requireEnvironment(name) {
    const value = process.env[name];
    if (!value) {
        throw new Error(`環境変数 ${name} が設定されていません`);
    }
    return value;
}

function readPrivateKey() {
    const privateKey = process.env.ASC_PRIVATE_KEY;
    const privateKeyPath = process.env.ASC_PRIVATE_KEY_PATH;
    if (privateKey && privateKeyPath) {
        throw new Error("ASC_PRIVATE_KEY と ASC_PRIVATE_KEY_PATH の両方が設定されています。どちらか一方にしてください");
    }
    if (privateKey) {
        return privateKey;
    }
    if (privateKeyPath) {
        return readFileSync(privateKeyPath, "utf8");
    }
    throw new Error("環境変数 ASC_PRIVATE_KEY か ASC_PRIVATE_KEY_PATH のどちらかが必要です");
}

export function credentialsFromEnvironment() {
    return {
        issuerId: requireEnvironment("ASC_ISSUER_ID"),
        keyId: requireEnvironment("ASC_KEY_ID"),
        privateKey: readPrivateKey(),
    };
}

function makeToken({ issuerId, keyId, privateKey }) {
    const issuedAt = Math.floor(Date.now() / 1000);
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const signingInput = `${encode({ alg: "ES256", kid: keyId, typ: "JWT" })}.${encode({
        iss: issuerId,
        iat: issuedAt,
        exp: issuedAt + TOKEN_LIFETIME_SECONDS,
        aud: "appstoreconnect-v1",
    })}`;
    const signature = sign("sha256", Buffer.from(signingInput), { key: privateKey, dsaEncoding: "ieee-p1363" });
    return `${signingInput}.${signature.toString("base64url")}`;
}

/** パスは `/v1/...` の形、またはレスポンスの `links.next` の完全な URL を受け付ける */
export async function requestApi(credentials, path, { method = "GET", body } = {}) {
    const url = path.startsWith("https://") ? path : `${API_BASE_URL}${path}`;
    const response = await fetch(url, {
        method,
        headers: {
            Authorization: `Bearer ${makeToken(credentials)}`,
            ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
        const responseBody = await response.text();
        const error = new Error(`App Store Connect API がエラーを返しました: ${method} ${response.status} ${url}\n${responseBody}`);
        error.status = response.status;
        throw error;
    }
    return response.status === 204 ? undefined : response.json();
}

/** `links.next` をたどって全件の `data` を返す */
export async function requestAllPages(credentials, path) {
    const resources = [];
    let nextPath = path;
    while (nextPath) {
        const response = await requestApi(credentials, nextPath);
        resources.push(...response.data);
        nextPath = response.links?.next;
    }
    return resources;
}

export function sleep(seconds) {
    return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}

/** 標準出力に書き、GitHub Actions 上ではジョブのサマリーにも書き出す */
export function writeSummary(markdown) {
    process.stdout.write(markdown);
    if (process.env.GITHUB_STEP_SUMMARY) {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
    }
}
