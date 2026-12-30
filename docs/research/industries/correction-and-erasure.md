# Correction and erasure in the GDPR

Accessed: 2026-12-30.

## Question

What do Articles 16, 17 and 19 of the GDPR ask of whoever decides to keep personal data? It decides what Kronomind's correction and purge must be able to do for a customer support memory ([EPIC-20](../../roadmap/epics/EPIC-20.md)). Kronomind holds invented data only. Nothing here says that Kronomind complies with anything: whether a purge that leaves a record without its content satisfies Article 17 is a question for a professional (Q-64).

Confidence labels: **confirmed** (read in the primary source), **likely**, **unverified**.

## Source

Regulation (EU) 2016/679, in the English text of the Official Journal, from the Publications Office of the European Union: `http://publications.europa.eu/resource/celex/32016R0679`, asked for as `application/xhtml+xml`. EUR-Lex itself still answered with an empty page. The text is the regulation as published on 4 May 2016. A consolidated version with later corrigenda was not read.

## Findings

| # | Finding | Where | Confidence |
|---|---|---|---|
| E1 | A person has the right to "the rectification of inaccurate personal data concerning him or her", "without undue delay", and "to have incomplete personal data completed, including by means of providing a supplementary statement". | Art. 16 | confirmed |
| E2 | The controller must erase personal data "without undue delay" where one of six grounds applies: (a) no longer necessary, (b) consent withdrawn and no other legal ground, (c) objection, (d) unlawfully processed, (e) a legal obligation to erase, (f) collected in relation to information society services offered to a child. | Art. 17(1) | confirmed |
| E3 | A controller that made the data public must take "reasonable steps, including technical measures, to inform controllers which are processing the personal data" that the person asked for "the erasure by such controllers of any links to, or copy or replication of, those personal data", "taking account of available technology and the cost of implementation". | Art. 17(2) | confirmed |
| E4 | Erasure does not apply "to the extent that processing is necessary" for (a) freedom of expression and information, (b) a legal obligation or a public task, (c) public health, (d) archiving, research or statistics where erasure would "render impossible or seriously impair" them, (e) legal claims. | Art. 17(3) | confirmed |
| E5 | The controller must "communicate any rectification or erasure ... to each recipient to whom the personal data have been disclosed, unless this proves impossible or involves disproportionate effort", and tell the person who those recipients are if asked. | Art. 19 | confirmed |
| E6 | The articles name no backup and no log, and give no technical definition of erasure. Copies are named once, in Article 17(2): those that other controllers hold of data the first one made public (E3). | Art. 16, 17 and 19, read whole | confirmed |

The mirror's statements in [other-industries.md](other-industries.md), R1 and R2, agree with E1, E2 and E4.

## What it means for Kronomind

- **Correction is what Kronomind does already** (E1). A wrong fact is invalidated and replaced; an incomplete one takes a supplementary statement as a new fact or an annotation. The wrong value stays in the history, marked wrong. Whether that is acceptable for one person's data is part of Q-64.
- **Erasure is purge** (E2). It needs to work on every store a deployment can use, so it must work on Postgres.
- **The deployment decides whether to purge** (E4). Kronomind cannot weigh a ground against an exception, so purge stays a command that a person runs with a reason.
- **The purge must say what it did not reach** (E3, E5, E6). The LLM provider that read a text in `remember` is a recipient in the ordinary sense of the word; whether it is one in the regulation's sense is a legal question. The command names what is left, so that a person can act on it.

## Not read

- Articles 4, 12, 18 and 21. Articles 5, 9 and 30 and the household exemption are in [personal-notes-and-gdpr.md](personal-notes-and-gdpr.md).
- The EDPB's guidelines, beyond what [other-industries.md](other-industries.md), R3, already cites.
