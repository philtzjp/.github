// Xcode Cloud のビルド実行と TestFlight のビルドを扱う共通処理。
import { requestAllPages, requestApi, sleep } from "./app-store-connect.mjs";

const POLL_INTERVAL_SECONDS = 30;

/** ビルド実行に紐づく TestFlight のビルドを返す。まだアップロードされていなければ undefined */
export async function fetchBuildOfBuildRun(credentials, buildRunId) {
    // `/v1/ciBuildRuns/{id}/builds` は fields[builds] を指定すると属性が null で返るため、
    // 関連からビルド ID だけを取り、状態は `/v1/builds/{id}` で取得する
    const relationship = await requestApi(credentials, `/v1/ciBuildRuns/${buildRunId}/relationships/builds`);
    const buildReference = relationship.data[0];
    if (!buildReference) {
        return undefined;
    }
    const response = await requestApi(
        credentials,
        `/v1/builds/${buildReference.id}?include=preReleaseVersion&fields[builds]=version,processingState,preReleaseVersion&fields[preReleaseVersions]=version`,
    );
    const { version: buildNumber, processingState } = response.data.attributes;
    if (!buildNumber || !processingState) {
        throw new Error(`TestFlight のビルド ${buildReference.id} のビルド番号または処理状態を取得できませんでした`);
    }
    const preReleaseVersion = response.included?.find((resource) => resource.type === "preReleaseVersions");
    return {
        id: response.data.id,
        buildNumber,
        processingState,
        version: preReleaseVersion?.attributes.version ?? "不明",
    };
}

/** ビルド実行に紐づく TestFlight のビルドが処理を終える（VALID）まで待つ */
export async function waitForProcessedBuild(credentials, buildRunId, timeoutSeconds) {
    const deadline = Date.now() + timeoutSeconds * 1000;
    for (;;) {
        const build = await fetchBuildOfBuildRun(credentials, buildRunId);
        if (build) {
            console.log(`TestFlight のビルド ${build.version}（${build.buildNumber}）: ${build.processingState}`);
            if (build.processingState === "VALID") {
                return build;
            }
            if (build.processingState === "FAILED" || build.processingState === "INVALID") {
                throw new Error(`TestFlight のビルド ${build.buildNumber} の処理が失敗しました（${build.processingState}）`);
            }
        } else {
            console.log("TestFlight へのアップロードを待っています");
        }
        if (Date.now() > deadline) {
            throw new Error("TestFlight のビルドが待機時間内に処理を終えませんでした");
        }
        await sleep(POLL_INTERVAL_SECONDS);
    }
}

async function isAssignedToBetaGroup(credentials, betaGroupId, buildId) {
    const assignedBuilds = await requestAllPages(credentials, `/v1/betaGroups/${betaGroupId}/relationships/builds?limit=200`);
    return assignedBuilds.some((build) => build.id === buildId);
}

/** ビルドを内部テストグループに割り当て、結果を文で返す。割り当て済みなら何もしない */
export async function assignToBetaGroup(credentials, betaGroupId, buildId) {
    if (await isAssignedToBetaGroup(credentials, betaGroupId, buildId)) {
        return "割り当て済み（変更なし）";
    }
    try {
        await requestApi(credentials, `/v1/betaGroups/${betaGroupId}/relationships/builds`, {
            method: "POST",
            body: { data: [{ type: "builds", id: buildId }] },
        });
    } catch (error) {
        // 別のワークフローが同時に割り当てた場合は競合になる。割り当て済みであれば成功として扱う
        if (error.status === 409 && (await isAssignedToBetaGroup(credentials, betaGroupId, buildId))) {
            return "割り当て済み（変更なし）";
        }
        throw error;
    }
    return "割り当てた";
}

/** ワークフローのビルド実行のうち、指定したコミットで成功した最新のものを返す */
export async function findSucceededBuildRunForCommit(credentials, workflowId, commitSha) {
    const buildRuns = await requestAllPages(credentials, `/v1/ciWorkflows/${workflowId}/buildRuns?limit=200`);
    const matchingBuildRuns = buildRuns
        .filter(
            (buildRun) =>
                buildRun.attributes.sourceCommit?.commitSha === commitSha &&
                buildRun.attributes.executionProgress === "COMPLETE" &&
                buildRun.attributes.completionStatus === "SUCCEEDED",
        )
        .sort((left, right) => right.attributes.number - left.attributes.number);
    if (matchingBuildRuns.length === 0) {
        throw new Error(`コミット ${commitSha} で成功した Xcode Cloud のビルド実行が見つかりません`);
    }
    return matchingBuildRuns[0];
}
