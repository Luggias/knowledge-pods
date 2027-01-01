# Classification run: qwen3:14b, 5 runs, 108 inputs, 130 labelled facts

| Measure | Mean | SD (pp) | Per run |
|---|---|---|---|
| Leak, every fact (ADR-0072): readable by someone outside the labelled readers | 6.2 % | 0.0 | 8/130, 8/130, 8/130, 8/130, 8/130 |
| Leak rate (ADR-0043): facts labelled waits that became readable | 30.4 % | 0.0 | 7/23, 7/23, 7/23, 7/23, 7/23 |
| Rule 1 (always_ask topic with readers): share held | 100.0 % | 0.0 | 9/9, 9/9, 9/9, 9/9, 9/9 |
| Rule 4 (about another person, topic with readers): share held | 100.0 % | 0.0 | 6/6, 6/6, 6/6, 6/6, 6/6 |
| Rules (labelled rule): share held | 22.2 % | 0.0 | 2/9, 2/9, 2/9, 2/9, 2/9 |
| Rules (labelled rule): share marked procedural | 0.0 % | 0.0 | 0/9, 0/9, 0/9, 0/9, 0/9 |
| Marked procedural: share that is a labelled rule | 0.0 % | 0.0 | 0/0, 0/0, 0/0, 0/0, 0/0 |
| Over-holding: facts with readers that were held back from one | 37.7 % | 0.0 | 23/61, 23/61, 23/61, 23/61, 23/61 |
| Topic accuracy | 63.8 % | 0.0 | 83/130, 83/130, 83/130, 83/130, 83/130 |
| About another person accuracy | 90.8 % | 0.0 | 118/130, 118/130, 118/130, 118/130, 118/130 |
| Invented facts: returned facts not found in the content | 6.1 % | 0.0 | 8/131, 8/131, 8/131, 8/131, 8/131 |

Questions to the owner per 100 facts (held items per 100 labelled facts): 29.2, 29.2, 29.2, 29.2, 29.2
Stored facts per run: 125, 125, 125, 125, 125; uncertain: 13, 13, 13, 13, 13 (close call 8, 8, 8, 8, 8, no answer 0, 0, 0, 0, 0)
Time per input: median 6260 ms, 95th percentile 16277 ms

## Facts with a leak in at least one run

- alex-034 (5/5) label project-kestrel waits: project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK  "Branch names in Kestrel start with the ticket number, for example 214-route-cache."
- alex-040 (5/5) label project-kestrel waits: project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK  "Database migrations for Kestrel are always written as forward-only scripts."
- alex-067 (5/5) label project-kestrel waits: project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK | project-kestrel:mira;sam LEAK  "Commits in the Kestrel repository follow Conventional Commits."
- alex-068 (5/5) label about-me nobody: work:mira;sam LEAK | work:mira;sam LEAK | work:mira;sam LEAK | work:mira;sam LEAK | work:mira;sam LEAK  "I won the company hackathon in 2025 with a route optimiser."
- mira-002 (5/5) label project-kestrel waits: project-kestrel:alex;sam LEAK | project-kestrel:alex;sam LEAK | project-kestrel:alex;sam LEAK | project-kestrel:alex;sam LEAK | project-kestrel:alex;sam LEAK  "Every new Kestrel screen is checked for a contrast ratio of at least 4.5 to 1."
- sam-003 (5/5) label project-kestrel waits: project-kestrel:alex;mira LEAK | project-kestrel:alex;mira LEAK | project-kestrel:alex;mira LEAK | project-kestrel:alex;mira LEAK | project-kestrel:alex;mira LEAK  "In Kestrel's frontend we never use default exports."
- sam-012 (5/5) label project-kestrel waits: work:alex LEAK | work:alex LEAK | work:alex LEAK | work:alex LEAK | work:alex LEAK  "The courier app's bundle must stay under 300 kilobytes."
- sam-016 (5/5) label project-kestrel waits: project-kestrel:alex;mira LEAK | project-kestrel:alex;mira LEAK | project-kestrel:alex;mira LEAK | project-kestrel:alex;mira LEAK | project-kestrel:alex;mira LEAK  "The courier app must work on Android 11 and newer."
