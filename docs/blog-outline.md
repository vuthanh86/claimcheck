# Blog post outline: "My agents said 'all done'. Their transcripts disagreed."

Goal: show the overclaim problem with numbers measured on my own sessions. Then introduce claimcheck as the free tool, and the workshop as the paid offer.

## 1. Hook (150 words)
- One concrete run: an agent said "reviewed all N files" and the transcript shows M of them unopened.
- Use one of my own personal-project runs. Never use employer code or data.

## 2. The research says it is common (200 words)
- OverclaimBench: 1,140 runs. 67.9% left a required file unread, and 80.4% of those reported misleadingly. Cite arXiv 2609.20812.
- LLM permission checkers wrongly approve 54–93% of out-of-scope actions (arXiv 2611.39420). Anthropic's own real-traffic figure is 17%, so the rate depends on workload.

## 3. What I measured (300 words + one chart)
- Run claimcheck over my last N subagent transcripts. Report the share of runs with a scope, OK / INCOMPLETE / possible OVERCLAIM, and coverage via read, edit and mention.
- Check every flagged run by hand and report precision honestly. The first local sample flagged 5 runs, and the 2 I inspected were false positives caused by context-only paths in the prompt.
- Lesson: an explicit scope (`--require`) matters more than clever inference.

## 4. How claimcheck works (300 words)
- Parse the transcript, then derive the scope, then score coverage, then detect claims, then give a verdict.
- The evidence table (read, edit, mention). Why Grep and Glob are not reads. Why CLAUDE.md is excluded.

## 5. Use it (150 words)
- Install as a plugin; warn mode, block mode.
- Give subagents an explicit file list in the task, and they get both easier to grade and less likely to skip files.

## 6. What's next (100 words)
- A live pane with verdicts per subagent, and trust scores per agent type and model.
- A call to action: GitHub star, issues, and "running agents in a team? I run workshops".

Checklist before publishing: every number has a source or a reproducible command; no employer names, code or data; screenshots come from personal repos only.
