# Guest answer without joining

In this fictional Fieldnote scenario, a product team wants an arborist to
answer one question about a report. The arborist should be able to contribute
without creating an account or joining the workspace. A workspace member
decides which answer the team adopts.

| Product decision | Expected behavior |
| --- | --- |
| Who can answer? | A signed-out visitor can answer through a guest link the team creates for that question. An ordinary question link sends them to sign in. |
| Who settles it? | A workspace member adopts the answer. Until then, the answer cannot change the approved proposal. |
| Can the guest revise the submission? | A guest link accepts one answer. A follow-up requires a fresh link. |
| How is the guest identified? | The guest supplies a display name. The receipt and member review label it unverified. |
| How long is a link valid? | The link expires after 30 days. |

Review question: Which decision still needs a targeted test before release?

This file is a review fixture for the GitHub PR Artifacts preview.
