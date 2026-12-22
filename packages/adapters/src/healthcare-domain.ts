import type { Domain } from '@kronomind/core';

/**
 * The healthcare domain, for a proof on invented records only (ADR 0026). It starts with the
 * entity types and predicates its scenarios use (FL-093); each further one is added when a
 * scenario needs it. A patient's own predicates hold many values, because a patient can have
 * several conditions, medications and allergies at once; a measured value and a dose are single-valued,
 * each about its own series or use (ADR 0028, ADR 0045). Every change to a stored fact waits for a
 * person's approval.
 */
export const healthcareDomain: Domain = {
  name: 'healthcare',
  entityTypes: ['patient', 'condition', 'medication', 'substance', 'measurement', 'medication_use'],
  predicates: [
    {
      name: 'has_condition',
      description:
        'A patient has a condition, for example the patient has_condition "type 2 diabetes mellitus".',
      cardinality: 'multi',
    },
    {
      name: 'takes',
      description: 'A patient takes a medication, for example the patient takes "metformin".',
      cardinality: 'multi',
    },
    {
      name: 'allergic_to',
      description: 'A patient is allergic to a substance, for example the patient allergic_to "penicillin".',
      cardinality: 'multi',
    },
    // ADR 0027: a negated clinical fact is its own predicate, never a flag.
    {
      name: 'ruled_out',
      description: 'A condition was ruled out for a patient, for example the patient ruled_out "asthma".',
      cardinality: 'multi',
    },
    {
      name: 'not_allergic_to',
      description:
        'A patient is not allergic to a substance, for example the patient not_allergic_to "penicillin".',
      cardinality: 'multi',
    },
    {
      name: 'not_taking',
      description: 'A patient does not take a medication, for example the patient not_taking "metformin".',
      cardinality: 'multi',
    },
    // ADR 0028: a measured value is a fact about the series of one test for one patient.
    {
      name: 'measured_as',
      description:
        'A measurement series had a value, with its unit, at the time the fact is valid, for example the HbA1c series of a patient measured_as "6.8" "%".',
      cardinality: 'single',
    },
    {
      name: 'measurement_of',
      description:
        'A measurement series belongs to a patient, for example the HbA1c series measurement_of the patient.',
      cardinality: 'single',
    },
    // ADR 0045: a dose is a fact about one patient's use of one medication, so a changed dose conflicts.
    {
      name: 'dosed_as',
      description:
        'A patient\'s use of one medication had a dose, as the text writes it, at the time the fact is valid, for example the metformin use of a patient dosed_as "500 mg twice daily".',
      cardinality: 'single',
    },
    {
      name: 'medication_use_of',
      description:
        'A medication use belongs to a patient, for example the metformin use medication_use_of the patient.',
      cardinality: 'single',
    },
  ],
  extractionInstructions: [
    'The records are invented. Extract only what the text states about a patient: a condition, a medication taken and its dose, an allergy to a substance, or a measured value. Do not infer a diagnosis.',
    'A dose belongs to the patient\'s use of one medication: an entity of type medication_use, named by the patient and the medication, such as "Patient/invented-a metformin". Give the dose as the text writes it.',
    "A letter's own date is when it was written, not when what it reports began. Give valid_from only from a date the text gives for the event itself.",
  ].join(' '),
  correctionPolicy: 'human_approval',
};

/** The predicates of the healthcare domain. */
export type HealthcarePredicate =
  | 'has_condition'
  | 'takes'
  | 'allergic_to'
  | 'ruled_out'
  | 'not_allergic_to'
  | 'not_taking'
  | 'measured_as'
  | 'measurement_of'
  | 'dosed_as'
  | 'medication_use_of';

/**
 * Each predicate and the one that says the opposite (ADR 0027). Conflict detection in core does
 * not know these pairs, so the FHIR import checks them: a statement over a live opposite is a
 * correction for a clinician to decide.
 */
export const OPPOSITE_PREDICATES: Readonly<Partial<Record<HealthcarePredicate, HealthcarePredicate>>> = {
  has_condition: 'ruled_out',
  ruled_out: 'has_condition',
  allergic_to: 'not_allergic_to',
  not_allergic_to: 'allergic_to',
  takes: 'not_taking',
  not_taking: 'takes',
};
