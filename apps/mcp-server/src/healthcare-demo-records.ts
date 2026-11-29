// INVENTED DATA. The demo's one patient and every record below are invented; no record of a
// real person is used. They tell the cases of the healthcare scenarios (FL-093) as one story.

const PATIENT = { reference: 'Patient/invented-a', display: 'Invented Patient A' };

const metformin = {
  resourceType: 'MedicationStatement',
  id: 'invented-ms-1',
  status: 'active',
  medicationCodeableConcept: { text: 'metformin' },
  subject: PATIENT,
  effectivePeriod: { start: '2026-01-10' },
};

const penicillinAllergy = {
  resourceType: 'AllergyIntolerance',
  id: 'invented-ai-1',
  clinicalStatus: { coding: [{ code: 'active' }] },
  verificationStatus: { coding: [{ code: 'confirmed' }] },
  code: { text: 'penicillin' },
  patient: PATIENT,
  onsetDateTime: '2025-11',
};

const diabetes = {
  resourceType: 'Condition',
  id: 'invented-c-1',
  clinicalStatus: { coding: [{ code: 'active' }] },
  verificationStatus: { coding: [{ code: 'confirmed' }] },
  code: { text: 'type 2 diabetes mellitus' },
  subject: PATIENT,
  onsetDateTime: '2025',
};

const asthma = {
  resourceType: 'Condition',
  id: 'invented-c-2',
  clinicalStatus: { coding: [{ code: 'active' }] },
  verificationStatus: { coding: [{ code: 'provisional' }] },
  code: { text: 'asthma' },
  subject: PATIENT,
  onsetDateTime: '2026-01',
};

const hba1c = {
  resourceType: 'Observation',
  id: 'invented-obs-1',
  status: 'final',
  code: { coding: [{ system: 'http://loinc.org', code: '4548-4' }], text: 'HbA1c' },
  subject: PATIENT,
  effectiveDateTime: '2026-01-10',
  valueQuantity: { value: 6.8, unit: '%', system: 'http://unitsofmeasure.org', code: '%' },
};

/** One import of the story: the day it happens, what it is, and the records it brings. */
export type DemoImport = {
  readonly at: string;
  readonly title: string;
  readonly records: readonly unknown[];
};

/** The story, in order of time. */
export const DEMO_IMPORTS: readonly DemoImport[] = [
  {
    at: '2026-01-10',
    title:
      'The first visit is recorded: metformin from today, a penicillin allergy, type 2 diabetes since 2025, possible asthma, and an HbA1c of 6.8 %.',
    records: [metformin, penicillinAllergy, diabetes, asthma, hba1c],
  },
  {
    at: '2026-03-01',
    title: 'Asthma is ruled out.',
    records: [
      {
        ...asthma,
        meta: { versionId: '2' },
        verificationStatus: { coding: [{ code: 'refuted' }] },
        recordedDate: '2026-03-01',
      },
    ],
  },
  {
    at: '2026-03-20',
    title: 'The laboratory corrects the HbA1c of 2026-01-10 to 7.1 %.',
    records: [
      {
        ...hba1c,
        meta: { versionId: '2' },
        status: 'corrected',
        valueQuantity: { ...hba1c.valueQuantity, value: 7.1 },
      },
    ],
  },
  {
    at: '2026-04-20',
    title: 'The allergy is found to be entered in error.',
    records: [
      {
        ...penicillinAllergy,
        meta: { versionId: '2' },
        verificationStatus: { coding: [{ code: 'entered-in-error' }] },
      },
    ],
  },
  {
    at: '2026-05-02',
    title: 'Metformin is stopped; its last day was 2026-05-01.',
    records: [
      {
        ...metformin,
        meta: { versionId: '2' },
        status: 'stopped',
        effectivePeriod: { start: '2026-01-10', end: '2026-05-01' },
      },
    ],
  },
];

/** The day the clinician decides, and the moment the questions are asked. */
export const DEMO_DECISION_DAY = '2026-05-03';
export const DEMO_NOW = '2026-05-04';

// FL-110: a second invented patient, whose records carry the ward labels of an invented code
// system, read by two invented clinicians.
export const DEMO_WARD_SYSTEM = 'http://example.org/fhir/CodeSystem/invented-ward';
const PATIENT_B = { reference: 'Patient/invented-b', display: 'Invented Patient B' };

export const DEMO_WARD_RECORDS = [
  {
    resourceType: 'MedicationStatement',
    id: 'invented-ms-b1',
    meta: { security: [{ system: DEMO_WARD_SYSTEM, code: 'ward:cardiology' }] },
    status: 'active',
    medicationCodeableConcept: { text: 'atorvastatin' },
    subject: PATIENT_B,
    effectivePeriod: { start: '2026-01-10' },
  },
  {
    resourceType: 'Condition',
    id: 'invented-c-b1',
    meta: { security: [{ system: DEMO_WARD_SYSTEM, code: 'ward:psychiatry' }] },
    clinicalStatus: { coding: [{ code: 'active' }] },
    verificationStatus: { coding: [{ code: 'confirmed' }] },
    code: { text: 'major depressive disorder' },
    subject: PATIENT_B,
    onsetDateTime: '2025-09-01',
  },
  {
    resourceType: 'AllergyIntolerance',
    id: 'invented-ai-b1',
    clinicalStatus: { coding: [{ code: 'active' }] },
    verificationStatus: { coding: [{ code: 'confirmed' }] },
    code: { text: 'penicillin' },
    patient: PATIENT_B,
    onsetDateTime: '2025-11-02',
  },
];

// FL-118: a third invented patient, written by two invented systems in two forms of one
// reference, with an allergy the patient disputes.
export const DEMO_RIGHTS_RECORDS = [
  {
    resourceType: 'AllergyIntolerance',
    id: 'invented-ai-c1',
    clinicalStatus: { coding: [{ code: 'active' }] },
    verificationStatus: { coding: [{ code: 'confirmed' }] },
    code: { text: 'penicillin' },
    patient: { reference: 'Patient/invented-c', display: 'Invented Patient C' },
    onsetDateTime: '2020-04-01',
  },
  {
    resourceType: 'MedicationStatement',
    id: 'invented-ms-c1',
    status: 'active',
    medicationCodeableConcept: { text: 'atorvastatin' },
    subject: { reference: 'Patient/Invented_C', display: 'Invented Patient C' },
    effectivePeriod: { start: '2026-01-10' },
  },
];

/** What the invented patient asks, what is decided, and what each side says, in order. */
export const DEMO_ANNOTATIONS = [
  ['amendment_request', 'The patient asks to remove the penicillin allergy.'],
  ['amendment_denial', 'Denied: a reaction was recorded in 2020.'],
  ['statement_of_disagreement', 'The patient states they have never reacted to penicillin.'],
  ['rebuttal', 'The 2020 reaction was observed by the invented ward.'],
] as const;
