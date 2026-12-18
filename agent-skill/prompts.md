# Example prompts for the Testdata Designer tool

Paste one of these into your AI assistant once the ToolBox MCP server is connected and the Testdata Designer tool is
enabled for agents. With the skill in `agent-skill/testdata-designer/` installed, the assistant follows the order
describe, check, run on its own; without it, say so in the prompt.

## Create

- Create two contacts with a request each, one request closed, in my dev environment. Describe the tables first and
  check the plan before you run it.
- I need 20 accounts with 3 contacts each for a demo. Names and cities should look German. Show me the check before
  the run.
- Fill the price list "Standard" with ten products. The price list exists already, do not create it.
- Create 50 opportunities spread over the last 12 months, about half of them won, linked to existing accounts
  (use the pool feature with five accounts).

## Test edge cases

- Create five contacts with edge cases switched on (longest names, special characters, empty optional fields) so I
  can test the form validations.
- Create a request whose end date is before its start date and one where both are the same day.

## Clean up

- Delete the test data of run AB234. Use the plan from the run.
- Which test runs did you create in this conversation? List the run ids and tables, but do not delete anything yet.

## When something fails

- The run reported failures. Explain each failure in plain words, say whether records exist now, and what I can do next
  (run what is missing, or clean up run AB234).
