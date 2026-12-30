import type { Domain } from '@kronomind/core';

/**
 * The customer support domain (EPIC-20), shown on invented data only. It holds what a support desk
 * needs to answer with: which account a customer works at, what each business policy says, and the
 * answer to each question. Every predicate is single-valued about its own entity, so a new answer
 * conflicts with the old one, and refund terms never conflict with shipping terms.
 *
 * What a business policy says changes only when a person approves; the other two are corrected at
 * once (ADR 0046). The domain itself is `human_approval`, because a merge of two customers follows
 * the domain, and must wait for a person.
 *
 * A customer is named by customer number, and a question as any customer would ask it. A purge
 * removes facts and sources and leaves the names of entities (Q-84), so a personal detail in an
 * entity's name would survive an erasure. The instructions forbid one; nothing checks that the model
 * obeys.
 */
export const customerSupportDomain: Domain = {
  name: 'customer_support',
  entityTypes: ['customer', 'account', 'business_policy', 'question'],
  predicates: [
    {
      name: 'works_at',
      description:
        'A customer works at an account, a company the desk serves, for example "Customer/C-1042" works_at "Northwind Bakery".',
      cardinality: 'single',
      correctionPolicy: 'automatic',
    },
    {
      name: 'has_terms',
      description:
        'A business policy says something to customers, for example "refunds" has_terms "within 30 days of delivery".',
      cardinality: 'single',
    },
    {
      name: 'has_answer',
      description:
        'A question has an answer the desk gives, for example "How do I export my invoices?" has_answer "Settings, Billing, Export".',
      cardinality: 'single',
      correctionPolicy: 'automatic',
    },
  ],
  extractionInstructions: [
    'The records are invented. Extract only what the text states: where a customer works, what a business policy says, or the answer to a question.',
    'Name a customer by customer number, as in "Customer/C-1042". Never use a personal name, an e-mail address or a telephone number, in a name or in a statement. If the text gives no customer number, extract nothing about that customer.',
    'Name a business policy by its one kind, in lower case, such as "refunds", "shipping" or "warranty". Name a question by the question itself, as any customer would ask it, with no detail of one customer.',
    "A text's own date is when it was written, not when what it reports began. Give valid_from only from a date the text gives for the change itself.",
  ].join(' '),
  correctionPolicy: 'human_approval',
};
