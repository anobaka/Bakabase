"use client";

import { GuideConcept } from "../GuideSections";

import { subscriptionConcepts } from "./concepts";

const ConceptDetail = ({ conceptId }: { conceptId: string }) => {
  if (!subscriptionConcepts.some((concept) => concept.id === conceptId)) return null;

  return <GuideConcept id={conceptId} topic="subscription" />;
};

export default ConceptDetail;
