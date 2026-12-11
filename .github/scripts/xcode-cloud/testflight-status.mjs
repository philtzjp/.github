// App Store Connect API から TestFlight のビルドと内部テストグループへの割り当て状況を取得し、Markdown で出力する。
//
// 必須の環境変数:
//   ASC_ISSUER_ID / ASC_KEY_ID / ASC_PRIVATE_KEY または ASC_PRIVATE_KEY_PATH（app-store-connect.mjs を参照）
//   ASC_APP_ID          App Store Connect のアプリ ID
//   ASC_BETA_GROUP_ID   確認する内部テストグループの ID
// 任意の環境変数:
//   WAIT_FOR_VERSION     指定したバージョンのビルドが TestFlight の処理を終えるまで待つ（例: 0.4.0）
//   WAIT_TIMEOUT_SECONDS 待つ上限の秒数（WAIT_FOR_VERSION を指定した場合は必須）
//   BUILD_LIMIT          表示するビルドの件数（既定 5）
import { credentialsFromEnvironment, requestAllPages, requestApi, requireEnvironment, sleep, writeSummary } from "./app-store-connect.mjs";

const POLL_INTERVAL_SECONDS = 30;

async function fetchStatus({ credentials, appId, betaGroupId, buildLimit }) {
    const buildsPath =
        `/v1/builds?filter[app]=${appId}&sort=-uploadedDate&limit=${buildLimit}` +
        "&include=preReleaseVersion,buildBetaDetail" +
        "&fields[builds]=version,uploadedDate,processingState,expired,preReleaseVersion,buildBetaDetail" +
        "&fields[preReleaseVersions]=version" +
        "&fields[buildBetaDetails]=internalBuildState";
    const [buildsResponse, betaGroupResponse, assignedBuilds] = await Promise.all([
        requestApi(credentials, buildsPath),
        requestApi(credentials, `/v1/betaGroups/${betaGroupId}?fields[betaGroups]=name,isInternalGroup,hasAccessToAllBuilds`),
        requestAllPages(credentials, `/v1/betaGroups/${betaGroupId}/relationships/builds?limit=200`),
    ]);

    const betaGroup = betaGroupResponse.data.attributes;
    const includedById = new Map((buildsResponse.included ?? []).map((resource) => [`${resource.type}:${resource.id}`, resource]));
    const assignedBuildIds = new Set(assignedBuilds.map((build) => build.id));

    const builds = buildsResponse.data.map((build) => {
        const preReleaseVersion = includedById.get(`preReleaseVersions:${build.relationships.preReleaseVersion.data?.id}`);
        const buildBetaDetail = includedById.get(`buildBetaDetails:${build.relationships.buildBetaDetail.data?.id}`);
        return {
            version: preReleaseVersion?.attributes.version ?? "不明",
            buildNumber: build.attributes.version,
            uploadedDate: build.attributes.uploadedDate,
            processingState: build.attributes.processingState,
            expired: build.attributes.expired,
            internalBuildState: buildBetaDetail?.attributes.internalBuildState ?? "不明",
            isAssigned: assignedBuildIds.has(build.id),
        };
    });
    return { betaGroup, builds };
}

function formatMarkdown({ betaGroup, builds }) {
    const rows = builds.map((build) =>
        [
            build.version,
            build.buildNumber,
            build.uploadedDate,
            build.processingState,
            build.internalBuildState,
            build.isAssigned ? "割り当て済み" : "未割り当て",
            build.expired ? "期限切れ" : "有効",
        ].join(" | "),
    );
    return [
        "## TestFlight の配信状況",
        "",
        `内部テストグループ: ${betaGroup.name}（すべてのビルドへのアクセス: ${betaGroup.hasAccessToAllBuilds ? "有効" : "無効"}）`,
        "",
        "| バージョン | ビルド番号 | アップロード日時 | 処理状態 | 内部テストの状態 | グループへの割り当て | 期限 |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        ...rows.map((row) => `| ${row} |`),
        "",
    ].join("\n");
}

async function main() {
    const credentials = credentialsFromEnvironment();
    const appId = requireEnvironment("ASC_APP_ID");
    const betaGroupId = requireEnvironment("ASC_BETA_GROUP_ID");
    const buildLimit = Number(process.env.BUILD_LIMIT ?? "5");
    const waitForVersion = process.env.WAIT_FOR_VERSION;
    const waitDeadline = waitForVersion ? Date.now() + Number(requireEnvironment("WAIT_TIMEOUT_SECONDS")) * 1000 : undefined;

    let status = await fetchStatus({ credentials, appId, betaGroupId, buildLimit });
    if (waitForVersion) {
        const isReady = (currentStatus) =>
            currentStatus.builds.some((build) => build.version === waitForVersion && build.processingState === "VALID");
        while (!isReady(status)) {
            if (Date.now() > waitDeadline) {
                writeSummary(formatMarkdown(status));
                throw new Error(`バージョン ${waitForVersion} のビルドが、待機時間内に TestFlight の処理を終えませんでした`);
            }
            await sleep(POLL_INTERVAL_SECONDS);
            status = await fetchStatus({ credentials, appId, betaGroupId, buildLimit });
        }
    }
    writeSummary(formatMarkdown(status));
}

main().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
