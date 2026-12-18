"use client";

import { GuideConcept } from "../GuideSections";

import { collectionConcepts } from "./concepts";

const ConceptDetail = ({ conceptId }: { conceptId: string }) => {
  if (!collectionConcepts.some((concept) => concept.id === conceptId)) return null;

  return <GuideConcept id={conceptId} topic="collection" />;
};

export default ConceptDetail;
