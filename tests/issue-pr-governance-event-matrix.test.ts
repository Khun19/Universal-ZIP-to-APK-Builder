import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";

const workflow = parse(readFileSync(".github/workflows/issue-pr-governance-sync.yml", "utf8"));
const pullRequestActions: string[] = workflow.on.pull_request.types;
const workflowRunActions: string[] = workflow.on.workflow_run.types;
const script: string = workflow.jobs.governance.steps.find(
  (step: any) => step.name === "Synchronize linked issues and evaluate merge readiness",
).with.script;
const start = script.indexOf("const WAIT_FOR_CHECKS_ACTIONS");
const end = script.indexOf("const eventPolicy", start);
assert.ok(start >= 0 && end > start, "workflow must define the tested event-policy functions");
const policySource = script.slice(start, end);
const sandbox: Record<string, any> = {};
runInNewContext(
  policySource + "\nthis.classifyGovernanceEvent = classifyGovernanceEvent; this.selectExactHeadPullRequests = selectExactHeadPullRequests;",
  sandbox,
);
const classify = sandbox.classifyGovernanceEvent as (eventName: string, payload: any) => any;
const selectExact = sandbox.selectExactHeadPullRequests as (prs: any[], sha: string) => any[];

test("workflow subscribes to all required pull_request lifecycle actions", () => {
  assert.deepEqual(
    [...pullRequestActions].sort(),
    ["opened", "reopened", "synchronize", "edited", "ready_for_review", "converted_to_draft", "closed"].sort(),
  );
});

test("workflow_run listens for completed builds", () => {
  assert.deepEqual(workflowRunActions, ["completed"]);
});

const eventFixtures: Array<[string, boolean]> = [
  ["opened", true],
  ["reopened", true],
  ["synchronize", true],
  ["edited", false],
  ["ready_for_review", true],
  ["converted_to_draft", false],
  ["closed", false],
];

for (const [action, shouldWait] of eventFixtures) {
  test(`pull_request.${action} fixture routes through the workflow policy`, () => {
    const policy = classify("pull_request", {
      action,
      pull_request: { number: 133, head: { sha: "exact-head" }, merged: false },
    });
    assert.equal(policy.kind, "pull_request");
    assert.equal(policy.pullRequestNumber, 133);
    assert.equal(policy.headSha, "exact-head");
    assert.equal(policy.shouldWait, shouldWait);
    assert.equal(policy.neverCloseIssues, true);
    assert.equal(policy.enforceBlockedOnReadyReview, action === "ready_for_review");
    assert.equal(policy.closedWithoutMerge, action === "closed");
  });
}

test("closed without merge and merged events remain distinct without closing linked issues", () => {
  const unmerged = classify("pull_request", {
    action: "closed",
    pull_request: { number: 133, head: { sha: "exact-head" }, merged: false },
  });
  const merged = classify("pull_request", {
    action: "closed",
    pull_request: { number: 133, head: { sha: "exact-head" }, merged: true },
  });
  assert.equal(unmerged.closedWithoutMerge, true);
  assert.equal(merged.closedWithoutMerge, false);
  assert.equal(merged.merged, true);
  assert.equal(unmerged.neverCloseIssues && merged.neverCloseIssues, true);
});

test("workflow_run.completed fixture captures unique candidate PRs and source SHA", () => {
  const policy = classify("workflow_run", {
    workflow_run: {
      conclusion: "success",
      head_sha: "exact-head",
      pull_requests: [{ number: 133 }, { number: 134 }, { number: 133 }],
    },
  });
  assert.equal(policy.kind, "workflow_run");
  assert.equal(policy.action, "success");
  assert.equal(policy.headSha, "exact-head");
  assert.deepEqual([...policy.pullRequestNumbers], [133, 134]);
  assert.equal(policy.shouldWait, false);
  assert.equal(policy.neverCloseIssues, true);
});

test("workflow_run reconciliation selects only PRs whose head SHA matches exactly", () => {
  const candidates = [
    { number: 133, head: { sha: "old-head" } },
    { number: 134, head: { sha: "exact-head" } },
    { number: 135, head: { sha: "merge-commit" } },
  ];
  assert.deepEqual(selectExact(candidates, "exact-head").map(pr => pr.number), [134]);
});

test("unknown event is ignored and cannot close issues", () => {
  const policy = classify("push", {});
  assert.equal(policy.kind, "ignored");
  assert.equal(policy.neverCloseIssues, true);
  assert.deepEqual([...policy.pullRequestNumbers], []);
});
