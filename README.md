# PickSixFB salary cap feed

Daily check at 12:27 UTC. Run `node cap.mjs` with Node 24 to rebuild cap.json.
Team totals and active player contract figures from [Over the Cap](https://overthecap.com/salary-cap-space). Position hints from [Sleeper](https://api.sleeper.app/v1/players/nfl) when matched by team and name.

Amounts in USD. Cut and trade values use standard pre-June 1 assumptions. A negative saving costs room. Restructures shift charges into future seasons. The checked timestamp records collection time, not the effective date of the latest transaction.
