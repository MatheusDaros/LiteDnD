# Feat relevance in check odds evidence

Direct paired probe: identical pressured field-medicine treatment, identical session, differing only by a `field medicine` feat.

| Prompt condition | Passes | Verdict | Cost |
| --- | ---: | --- | ---: |
| current main baseline | 0/3 | fail | $0.0094 |
| broad guidance v1 | 1/3 | fail | $0.0092 |
| advantage-by-default guidance v2 | 2/3 | pass | $0.0095 |

Guidance v2 text tested locally and then reverted:

> sheet expertise changes odds: when a feat or proficiency directly matches the element, use advantage by default; when advantage already applies or is clearly too coarse for the situation, lower difficultyClass relative to an untrained character attempting the same element in the same situation.
