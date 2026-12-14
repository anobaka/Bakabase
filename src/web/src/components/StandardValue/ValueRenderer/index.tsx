import type { Dayjs } from "dayjs";
import type { Duration } from "dayjs/plugin/duration";
import type { LinkValue, TagValue } from "@/components/StandardValue/models";
import type { StandardValueOf } from "@/components/Property/PropertySystem";

import dj from "dayjs";

import StringValueRenderer from "./Renderers/StringValueRenderer";
import NumberValueRenderer from "./Renderers/NumberValueRenderer";
import BooleanValueRenderer from "./Renderers/BooleanValueRenderer";
import LinkValueRenderer from "./Renderers/LinkValueRenderer";
import DateTimeValueRenderer from "./Renderers/DateTimeValueRenderer";

import { PropertyType } from "@/sdk/constants";
import { StandardValueType } from "@/sdk/constants";
import {
  MultilevelValueRenderer,
  TagsValueRenderer,
  TimeValueRenderer,
} from "@/components/StandardValue";
import { buildLogger } from "@/components/utils";

type Props<T extends StandardValueType = StandardValueType> = {
  /**
   * The runtime (deserialized) value matching `type`. Typed callers get
   * compile-time checking via the StandardValueOf mapping; the DateTime/Time
   * branches additionally tolerate raw API shapes (string/number) at runtime.
   */
  value?: StandardValueOf<T> | string | number | null;
  type: T;
  variant?: "default" | "light";
  propertyType?: PropertyType;
};

const log = buildLogger("StandardValueRenderer");

const StandardValueRenderer = <T extends StandardValueType = StandardValueType>(
  props: Props<T>,
) => {
  const { value, type, variant = "default", propertyType } = props;

  // log(props);

  switch (type) {
    case StandardValueType.String:
      return (
        <StringValueRenderer
          multiline={propertyType == PropertyType.MultilineText}
          value={value as string}
          variant={variant}
        />
      );
    case StandardValueType.ListString: {
      return (
        <TagsValueRenderer
          value={(value as string[])?.map<TagValue>((v) => ({ name: v }))}
          variant={variant}
        />
      );
    }
    case StandardValueType.Decimal:
      return (
        <NumberValueRenderer
          as={
            propertyType == undefined ||
            propertyType == PropertyType.Rating ||
            propertyType == PropertyType.Number
              ? "number"
              : "progress"
          }
          value={value as number}
          variant={variant}
        />
      );
    case StandardValueType.Link:
      return <LinkValueRenderer value={value as LinkValue} variant={variant} />;
    case StandardValueType.Boolean:
      return <BooleanValueRenderer value={value as boolean} variant={variant} />;
    case StandardValueType.DateTime: {
      const dayjsValue: Dayjs | undefined =
        value == undefined
          ? undefined
          : dj.isDayjs(value)
            ? value
            : dj(typeof value === "string" || typeof value === "number" ? value : undefined);

      return (
        <DateTimeValueRenderer
          as={
            propertyType == undefined || propertyType == PropertyType.DateTime ? "datetime" : "date"
          }
          format={
            propertyType == undefined || propertyType == PropertyType.DateTime
              ? "YYYY-MM-DD HH:mm:ss"
              : "YYYY-MM-DD"
          }
          value={dayjsValue}
          variant={variant}
        />
      );
    }
    case StandardValueType.Time: {
      return <TimeValueRenderer format={"HH:mm:ss"} value={value as Duration} variant={variant} />;
    }
    case StandardValueType.ListListString: {
      return <MultilevelValueRenderer value={value as string[][]} variant={variant} />;
    }
    case StandardValueType.ListTag:
      return <TagsValueRenderer value={value as TagValue[]} variant={variant} />;
    default:
      return null;
  }
};

export default StandardValueRenderer;
