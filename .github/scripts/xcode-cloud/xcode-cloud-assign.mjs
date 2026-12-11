// 指定したコミットで成功した Xcode Cloud のビルド実行を探し、TestFlight の処理完了を待って内部テストグループに割り当てる。
//
// 必須の環境変数:
//   ASC_ISSUER_ID / ASC_KEY_ID / ASC_PRIVATE_KEY または ASC_PRIVATE_KEY_PATH（app-store-connect.mjs を参照）
//   ASC_CI_WORKFLOW_ID          Xcode Cloud ワークフローの ID
//   ASC_BETA_GROUP_ID           ビルドを割り当てる内部テストグループの ID
//   COMMIT_SHA                  Xcode Cloud がビルドしたコミット
//   PROCESSING_TIMEOUT_SECONDS  TestFlight の処理完了を待つ上限の秒数
import { credentialsFromEnvironment, requestApi, requireEnvironment, writeSummary } from "./app-store-connect.mjs";
import { assignToBetaGroup, findSucceededBuildRunForCommit, waitForProcessedBuild } from "./xcode-cloud.mjs";

async function main() {
    const credentials = credentialsFromEnvironment();
    const workflowId = requireEnvironment("ASC_CI_WORKFLOW_ID");
    const betaGroupId = requireEnvironment("ASC_BETA_GROUP_ID");
    const commitSha = requireEnvironment("COMMIT_SHA");
    const processingTimeoutSeconds = Number(requireEnvironment("PROCESSING_TIMEOUT_SECONDS"));

    const [buildRun, betaGroup] = await Promise.all([
        findSucceededBuildRunForCommit(credentials, workflowId, commitSha),
        requestApi(credentials, `/v1/betaGroups/${betaGroupId}?fields[betaGroups]=name`),
    ]);
    console.log(`コミット ${commitSha} の Xcode Cloud のビルド実行 #${buildRun.attributes.number} を対象にします`);

    const build = await waitForProcessedBuild(credentials, buildRun.id, processingTimeoutSeconds);
    const assignmentResult = await assignToBetaGroup(credentials, betaGroupId, build.id);

    writeSummary(
        [
            "## TestFlight の内部テストグループへの割り当て",
            "",
            "| 項目 | 結果 |",
            "| --- | --- |",
            `| コミット | ${commitSha} |`,
            `| ビルド実行 | #${buildRun.attributes.number}（${buildRun.attributes.startReason}） |`,
            `| バージョン | ${build.version} |`,
            `| ビルド番号 | ${build.buildNumber} |`,
            `| 内部テストグループ「${betaGroup.data.attributes.name}」 | ${assignmentResult} |`,
            "",
        ].join("\n"),
    );
}

main().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
