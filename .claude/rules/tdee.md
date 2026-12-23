---
paths:
  - "src/**"
---

## TDEE comes only from logged food and weight
- **Why:** the person's own data is the point of the app. Other apps mix in other things: MacroFactor's trend can include the goal rate, and it revises past values.
- **Instead:** let trendline-core work it out. If someone says roughly what they burn, that's only a first guess until there's enough data. Don't add a manual override, and never import or use another app's trend or TDEE.
