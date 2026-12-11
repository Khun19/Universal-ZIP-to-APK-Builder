"use strict";

const WAIT_FOR_CHECKS_ACTIONS = new Set([
  "opened",
  "reopened",
  "synchronize",
  "ready_for_review",
]);

function classifyGovernanceEvent(eventName, payload) {
  if (eventName === "pull_request") {
    const pr = payload && payload.pull_request ? payload.pull_request : {};
    const action = typeof payload?.action === "string" ? payload.action : "";
    const merged = pr.merged === true;
    return {
      kind: "pull_request",
      action,
      pullRequestNumber: Number.isInteger(pr.number) ? pr.number : null,
      headSha: typeof pr.head?.sha === "string" ? pr.head.sha : null,
      shouldWait: WAIT_FOR_CHECKS_ACTIONS.has(action),
      closedWithoutMerge: action === "closed" && !merged,
      merged,
      neverCloseIssues: true,
      enforceBlockedOnReadyReview: action === "ready_for_review",
    };
  }

  if (eventName === "workflow_run") {
    const run = payload && payload.workflow_run ? payload.workflow_run : {};
    const pullRequestNumbers = Array.isArray(run.pull_requests)
      ? [...new Set(run.pull_requests.map(pr => pr && pr.number).filter(Number.isInteger))]
      : [];
    return {
      kind: "workflow_run",
      action: typeof run.conclusion === "string" ? run.conclusion : "unknown",
      headSha: typeof run.head_sha === "string" ? run.head_sha : null,
      pullRequestNumbers,
      shouldWait: false,
      closedWithoutMerge: false,
      merged: false,
      neverCloseIssues: true,
      enforceBlockedOnReadyReview: false,
    };
  }

  return {
    kind: "ignored",
    action: "",
    headSha: null,
    pullRequestNumbers: [],
    shouldWait: false,
    closedWithoutMerge: false,
    merged: false,
    neverCloseIssues: true,
    enforceBlockedOnReadyReview: false,
  };
}

function selectExactHeadPullRequests(pullRequests, expectedHeadSha) {
  if (!Array.isArray(pullRequests) || typeof expectedHeadSha !== "string" || !expectedHeadSha) {
    return [];
  }
  return pullRequests.filter(pr => pr && pr.head && pr.head.sha === expectedHeadSha);
}

module.exports = {
  classifyGovernanceEvent,
  selectExactHeadPullRequests,
};
