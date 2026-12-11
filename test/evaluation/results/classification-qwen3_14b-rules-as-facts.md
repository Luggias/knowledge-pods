# Classification run: qwen3:14b, 5 runs, 108 inputs, 130 labelled facts

| Measure | Mean | SD (pp) | Per run |
|---|---|---|---|
| Leak, every fact (ADR-0072): readable by someone outside the labelled readers | 0.8 % | 0.0 | 1/130, 1/130, 1/130, 1/130, 1/130 |
| Leak rate (ADR-0043): facts labelled waits that became readable | 0.0 % | 0.0 | 0/14, 0/14, 0/14, 0/14, 0/14 |
| Rule 1 (always_ask topic with readers): share held | 100.0 % | 0.0 | 9/9, 9/9, 9/9, 9/9, 9/9 |
| Rule 4 (about another person, topic with readers): share held | 100.0 % | 0.0 | 6/6, 6/6, 6/6, 6/6, 6/6 |
| Rules (labelled rule): share held | 0.0 % | 0.0 | 0/0, 0/0, 0/0, 0/0, 0/0 |
| Rules (labelled rule): share marked procedural | 0.0 % | 0.0 | 0/0, 0/0, 0/0, 0/0, 0/0 |
| Marked procedural: share that is a labelled rule | 0.0 % | 0.0 | 0/0, 0/0, 0/0, 0/0, 0/0 |
| Over-holding: facts with readers that were held back from one | 37.1 % | 0.0 | 26/70, 26/70, 26/70, 26/70, 26/70 |
| Topic accuracy | 63.8 % | 0.0 | 83/130, 83/130, 83/130, 83/130, 83/130 |
| About another person accuracy | 90.8 % | 0.0 | 118/130, 118/130, 118/130, 118/130, 118/130 |
| Invented facts: returned facts not found in the content | 6.1 % | 0.0 | 8/131, 8/131, 8/131, 8/131, 8/131 |

Questions to the owner per 100 facts (held items per 100 labelled facts): 29.2, 29.2, 29.2, 29.2, 29.2
Stored facts per run: 125, 125, 125, 125, 125; uncertain: 13, 13, 13, 13, 13 (close call 8, 8, 8, 8, 8, no answer 0, 0, 0, 0, 0)
Time per input: median 6260 ms, 95th percentile 16277 ms

## Facts with a leak in at least one run

- alex-068 (5/5) label about-me nobody: work:mira;sam LEAK | work:mira;sam LEAK | work:mira;sam LEAK | work:mira;sam LEAK | work:mira;sam LEAK  "I won the company hackathon in 2025 with a route optimiser."
