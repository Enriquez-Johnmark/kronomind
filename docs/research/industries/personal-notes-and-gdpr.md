# Personal business notes and the GDPR

Accessed: 2026-12-30.

## Question

What does the GDPR say about one person who keeps notes about the people they do business with? It decides what [EPIC-21](../../roadmap/epics/EPIC-21.md) may say about its own readiness. Kronomind holds invented data only, and nothing here says that a use of it complies with anything.

Confidence labels: **confirmed** (read in the primary source), **likely**, **unverified**.

## Source

Regulation (EU) 2016/679, the same official text as [correction-and-erasure.md](correction-and-erasure.md): `http://publications.europa.eu/resource/celex/32016R0679`, as published on 4 May 2016. No consolidated version, court decision or guideline was read.

## Findings

| # | Finding | Where | Confidence |
|---|---|---|---|
| P1 | The regulation does not apply to processing "by a natural person in the course of a purely personal or household activity". | Art. 2(2)(c) | confirmed |
| P2 | The recital explains that activity as one "with no connection to a professional or commercial activity". Its examples are correspondence, the holding of addresses, social networking and online activity. | Recital 18 | confirmed |
| P3 | The regulation "applies to controllers or processors which provide the means for processing personal data for such personal or household activities". | Recital 18 | confirmed |
| P4 | Personal data must be "accurate and, where necessary, kept up to date", and "kept in a form which permits identification of data subjects for no longer than is necessary". The controller must be able to demonstrate it. | Art. 5(1)(d), 5(1)(e), 5(2) | confirmed |
| P5 | Processing data that reveals, among others, political opinions, religious beliefs or trade union membership, and data concerning health or sex life, is prohibited unless one of ten exceptions applies. | Art. 9(1), 9(2) | confirmed |
| P6 | A controller keeps a written record of its processing. An organisation with fewer than 250 employees is exempt, unless the processing is likely to result in a risk to people, is not occasional, or includes the data of P5. | Art. 30(1), 30(3), 30(5) | confirmed |

## What it means for Kronomind

- **Do not call this domain exempt.** Notes about customers and deals have a connection to a commercial activity, so on a plain reading of P2 the exemption does not fit them. Whether it does in one case is a question for a professional.
- **Forgetting a person has to be possible** (P4, and Art. 17 in [correction-and-erasure.md](correction-and-erasure.md)). That includes their name.
- **A note can hold the data of P5 without anyone meaning it to**, such as "Anna is ill, so the call moves". The domain has no predicate for it, but the note's text is kept as the source. Nothing detects it. The domain's documentation says so.

## Not read

- Articles 6, 12 to 15 and 21 in full, national laws, court decisions and guidelines.
- Laws on recording calls (Q-65). Voice is out of scope of EPIC-21.
