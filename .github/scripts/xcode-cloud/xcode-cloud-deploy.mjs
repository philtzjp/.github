// Xcode Cloud のワークフローを指定したブランチで起動し、完了と TestFlight の処理を待って、ビルドを内部テストグループに割り当てる。
//
// 必須の環境変数:
//   ASC_ISSUER_ID / ASC_KEY_ID / ASC_PRIVATE_KEY または ASC_PRIVATE_KEY_PATH（app-store-connect.mjs を参照）
//   ASC_CI_WORKFLOW_ID    起動する Xcode Cloud ワークフローの ID
//   ASC_BETA_GROUP_ID     ビルドを割り当てる内部テストグループの ID
//   GIT_BRANCH            ビルドするブランチ名（例: main）
//   ASSIGN_BETA_GROUP     "true" なら内部テストグループに割り当てる、"false" なら割り当てない
//   BUILD_TIMEOUT_SECONDS Xcode Cloud のビルド完了を待つ上限の秒数
//   PROCESSING_TIMEOUT_SECONDS TestFlight の処理完了を待つ上限の秒数
import { credentialsFromEnvironment, requestAllPages, requestApi, requireEnvironment, sleep, writeSummary } from "./app-store-connect.mjs";
import { assignToBetaGroup, waitForProcessedBuild } from "./xcode-cloud.mjs";

const POLL_INTERVAL_SECONDS = 30;

function parseBoolean(name) {
    const value = requireEnvironment(name);
    if (value !== "true" && value !== "false") {
        throw new Error(`環境変数 ${name} は "true" か "false" にしてください（現在: ${value}）`);
    }
    return value === "true";
}

async function findBranchReference(credentials, workflowId, branch) {
    const repository = await requestApi(credentials, `/v1/ciWorkflows/${workflowId}/repository`);
    const references = await requestAllPages(credentials, `/v1/scmRepositories/${repository.data.id}/gitReferences?limit=200`);
    const reference = references.find(
        (candidate) => candidate.attributes.canonicalName === `refs/heads/${branch}` && !candidate.attributes.isDeleted,
    );
    if (!reference) {
        throw new Error(`Xcode Cloud のリポジトリにブランチ ${branch} が見つかりません`);
    }
    return reference;
}

async function startBuildRun(credentials, workflowId, referenceId) {
    const response = await requestApi(credentials, "/v1/ciBuildRuns", {
        method: "POST",
        body: {
            data: {
                type: "ciBuildRuns",
                relationships: {
                    workflow: { data: { type: "ciWorkflows", id: workflowId } },
                    sourceBranchOrTag: { data: { type: "scmGitReferences", id: referenceId } },
                },
            },
        },
    });
    return response.data;
}

async function waitForBuildRun(credentials, buildRunId, timeoutSeconds) {
    const deadline = Date.now() + timeoutSeconds * 1000;
    for (;;) {
        const buildRun = (await requestApi(credentials, `/v1/ciBuildRuns/${buildRunId}`)).data;
        const { executionProgress, completionStatus, number } = buildRun.attributes;
        console.log(`Xcode Cloud のビルド #${number}: ${executionProgress}${completionStatus ? ` / ${completionStatus}` : ""}`);
        if (executionProgress === "COMPLETE") {
            if (completionStatus !== "SUCCEEDED") {
                throw new Error(`Xcode Cloud のビルド #${number} が成功しませんでした（${completionStatus}）`);
            }
            return buildRun;
        }
        if (Date.now() > deadline) {
            throw new Error(`Xcode Cloud のビルド #${number} が待機時間内に完了しませんでした`);
        }
        await sleep(POLL_INTERVAL_SECONDS);
    }
}

async function main() {
    const credentials = credentialsFromEnvironment();
    const workflowId = requireEnvironment("ASC_CI_WORKFLOW_ID");
    const betaGroupId = requireEnvironment("ASC_BETA_GROUP_ID");
    const branch = requireEnvironment("GIT_BRANCH");
    const shouldAssignBetaGroup = parseBoolean("ASSIGN_BETA_GROUP");
    const buildTimeoutSeconds = Number(requireEnvironment("BUILD_TIMEOUT_SECONDS"));
    const processingTimeoutSeconds = Number(requireEnvironment("PROCESSING_TIMEOUT_SECONDS"));

    const [workflow, betaGroup, reference] = await Promise.all([
        requestApi(credentials, `/v1/ciWorkflows/${workflowId}?fields[ciWorkflows]=name`),
        requestApi(credentials, `/v1/betaGroups/${betaGroupId}?fields[betaGroups]=name`),
        findBranchReference(credentials, workflowId, branch),
    ]);
    const workflowName = workflow.data.attributes.name;
    const betaGroupName = betaGroup.data.attributes.name;

    const startedBuildRun = await startBuildRun(credentials, workflowId, reference.id);
    console.log(`Xcode Cloud のワークフロー「${workflowName}」を ${branch} で起動しました（#${startedBuildRun.attributes.number}）`);

    const buildRun = await waitForBuildRun(credentials, startedBuildRun.id, buildTimeoutSeconds);
    const build = await waitForProcessedBuild(credentials, buildRun.id, processingTimeoutSeconds);
    const assignmentResult = shouldAssignBetaGroup
        ? await assignToBetaGroup(credentials, betaGroupId, build.id)
        : "割り当てない指定のため省略";

    writeSummary(
        [
            "## Xcode Cloud のビルドと配信",
            "",
            "| 項目 | 結果 |",
            "| --- | --- |",
            `| ワークフロー | ${workflowName} |`,
            `| ブランチ | ${branch} |`,
            `| ビルド実行 | #${buildRun.attributes.number}（${buildRun.attributes.completionStatus}） |`,
            `| コミット | ${buildRun.attributes.sourceCommit?.commitSha ?? "不明"} |`,
            `| バージョン | ${build.version} |`,
            `| ビルド番号 | ${build.buildNumber} |`,
            `| 内部テストグループ「${betaGroupName}」 | ${assignmentResult} |`,
            "",
        ].join("\n"),
    );
}

main().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
