import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  classifyGovernanceEvent,
  selectExactHeadPullRequests,
} = require("../scripts/issue-pr-governance-policy.cjs");

const actions = [
  ["opened", true],
  ["reopened", true],
  ["synchronize", true],
  ["edited", false],
  ["ready_for_review", true],
  ["converted_to_draft", false],
  ["closed", false],
];

for (const [action, shouldWait] of actions) {
  test(`pull_request.${action} event policy is explicit and never closes issues`, () => {
    const policy = classifyGovernanceEvent("pull_request", {
      action,
      pull_request: {
        number: 133,
        head: { sha: "abc123" },
        merged: false,
      },
    });
    assert.equal(policy.kind, "pull_request");
    assert.equal(policy.pullRequestNumber, 133);
    assert.equal(policy.headSha, "abc123");
    assert.equal(policy.shouldWait, shouldWait);
    assert.equal(policy.neverCloseIssues, true);
    assert.equal(policy.enforceBlockedOnReadyReview, action === "ready_for_review");
    assert.equal(policy.closedWithoutMerge, action === "closed");
  });
}

test("closed event after merge is distinguished from closed without merge", () => {
  const policy = classifyGovernanceEvent("pull_request", {
    action: "closed",
    pull_request: { number: 133, head: { sha: "abc123" }, merged: true },
  });
  assert.equal(policy.closedWithoutMerge, false);
  assert.equal(policy.merged, true);
  assert.equal(policy.neverCloseIssues, true);
});

test("workflow_run.completed captures candidate PRs and exact source head", () => {
  const policy = classifyGovernanceEvent("workflow_run", {
    workflow_run: {
      conclusion: "success",
      head_sha: "exact-head",
      pull_requests: [{ number: 133 }, { number: 134 }, { number: 133 }],
    },
  });
  assert.equal(policy.kind, "workflow_run");
  assert.equal(policy.action, "success");
  assert.equal(policy.headSha, "exact-head");
  assert.deepEqual(policy.pullRequestNumbers, [133, 134]);
  assert.equal(policy.shouldWait, false);
  assert.equal(policy.neverCloseIssues, true);
});

test("workflow_run reconciliation ignores PRs whose head SHA does not match", () => {
  const candidates = [
    { number: 133, head: { sha: "old-head" } },
    { number: 134, head: { sha: "exact-head" } },
    { number: 135, head: { sha: "merge-commit" } },
  ];
  assert.deepEqual(
    selectExactHeadPullRequests(candidates, "exact-head").map(pr => pr.number),
    [134],
  );
});

test("unknown events are ignored without issue-closing side effects", () => {
  const policy = classifyGovernanceEvent("push", {});
  assert.equal(policy.kind, "ignored");
  assert.equal(policy.neverCloseIssues, true);
  assert.deepEqual(policy.pullRequestNumbers, []);
});
