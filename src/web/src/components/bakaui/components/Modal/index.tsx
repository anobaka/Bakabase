"use client";

import type { ModalProps as NextUIModalProps } from "@heroui/react";
import type { ComponentPropsWithoutRef, Ref, ReactNode } from "react";
import type { ButtonProps } from "@/components/bakaui";
import type { DestroyableProps } from "@/components/bakaui/types";

import {
  Modal as NextUiModal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  useModalContext,
} from "@heroui/react";
import { forwardRef, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import _ from "lodash";

import { Button, toast } from "@/components/bakaui";

interface ISimpleFooter {
  startContent?: ReactNode;
  actions: ("ok" | "cancel")[];
  okProps?: ButtonProps & { ref?: Ref<HTMLButtonElement> };
  cancelProps?: ButtonProps & { ref?: Ref<HTMLButtonElement> };
}

type Size = "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl" | "5xl" | "6xl" | "7xl" | "full";

export interface ModalProps extends DestroyableProps, Omit<NextUIModalProps, "children" | "size"> {
  title?: any;
  children?: any;
  defaultVisible?: boolean;
  visible?: boolean;
  footer?: any | boolean | ISimpleFooter;
  onClose?: () => void;
  onOk?: () => any;
  /** For multi-step dialogs, keep the current step open when onOk returns false. */
  keepOpenOnFalse?: boolean;
  size?: Size;
  okProps?: ButtonProps;
}

// HeroUI sets aria-describedby to the entire body. Honor an explicit description
// on the native dialog after HeroUI has assembled its accessibility attributes.
const DialogWithDescription = forwardRef<
  HTMLElement,
  ComponentPropsWithoutRef<"section"> & { "data-description-id"?: string }
>(function DialogWithDescription({ "data-description-id": descriptionId, ...props }, ref) {
  const { Component } = useModalContext();
  return <Component {...props} ref={ref} aria-describedby={descriptionId} />;
});
/**
 *
 * @param props.style.maxWidth: set this property to value like '85vw' to extend the width of the modal
 * @returns
 */
const Modal = (props: ModalProps) => {
  const {
    title,
    children,
    defaultVisible,
    visible: visibleProp,
    footer,
    onClose: onCloseProp,
    onOk,
    keepOpenOnFalse,
    size: sizeProp,
    okProps,
    className: classNameProp,
    classNames: classNamesProp,
    onDestroyed,
    ...restProps
  } = props;

  const { t } = useTranslation();
  const [visible, setVisible] = useState(defaultVisible ?? visibleProp);

  const [size, setSize] = useState<NextUIModalProps["size"]>();

  const [okLoading, setOkLoading] = useState(false);
  const domRef = useRef<HTMLElement | null>(null);
  const isOpen = visibleProp != undefined ? visibleProp : visible;

  const autoFocused = useRef(false);

  // An explicit scope (for example the compact file inspector) owns its theme and density.
  const hasScope = classNameProp?.split(/\s+/).includes("bk-root");
  const classNameParts: string[] = hasScope ? [] : ["bk-root", "bk-workspace", "bk-dialog"];

  switch (sizeProp) {
    case "5xl":
      classNameParts.push("max-w-5xl");
      break;
    case "6xl":
      classNameParts.push("max-w-6xl");
      break;
    case "7xl":
      classNameParts.push("max-w-7xl");
      break;
    default:
      break;
  }

  if (classNameProp) {
    classNameParts.push(classNameProp);
  }
  const className = classNameParts.join(" ");

  useEffect(() => {
    // console.log('modal initialized');
  }, []);

  useEffect(() => {
    switch (sizeProp) {
      case "sm":
        setSize("sm");
        break;
      case "md":
        setSize("lg");
        break;
      case "lg":
        setSize("2xl");
        break;
      case "2xl":
        setSize("2xl");
        break;
      case "3xl":
        setSize("3xl");
        break;
      case "4xl":
        setSize("4xl");
        break;
      case "5xl":
      case "6xl":
      case "7xl":
        setSize("5xl");
        break;
      case "xl":
        setSize("5xl");
        break;
      case "full":
        setSize("full");
        break;
      default:
        setSize(undefined);
    }
  }, [sizeProp]);

  const onClose = () => {
    setVisible(false);
    onCloseProp?.();
  };

  const renderFooter = () => {
    if (footer === false) {
      return null;
    }

    const simpleFooter: ISimpleFooter | undefined =
      footer === undefined || footer === true
        ? {
            actions: ["ok", "cancel"],
          }
        : footer?.["actions"]
          ? (footer as ISimpleFooter)
          : undefined;

    if (simpleFooter == undefined) {
      return <ModalFooter>{footer}</ModalFooter>;
    }

    const elements: any[] = [];

    if (simpleFooter.actions.includes("cancel")) {
      const { children, ref, ...otherProps } = simpleFooter.cancelProps || {};

      elements.push(
        <Button
          key={"cancel"}
          ref={ref}
          color="danger"
          variant="light"
          onPress={otherProps.onPress ?? onClose}
          {...otherProps}
        >
          {children ?? t<string>("Close")}
        </Button>,
      );
    }
    if (simpleFooter.actions.includes("ok")) {
      const { children, ref, autoFocus, ...otherProps } = {
        ...simpleFooter.okProps,
        ...okProps,
      };

      elements.push(
        <Button
          key={"ok"}
          ref={(r) => {
            if (typeof ref === "function") {
              ref(r);
            } else {
              if (ref && typeof ref === "object" && "current" in ref) {
                (ref as React.MutableRefObject<HTMLButtonElement | null>).current = r;
              }
            }
            if (r && !autoFocused.current && autoFocus) {
              autoFocused.current = true;
              r.focus();
            }
          }}
          color="primary"
          isLoading={okLoading}
          onPress={async (e) => {
            const r: unknown = onOk ? onOk() : otherProps.onPress?.(e);

            if (r instanceof Promise) {
              setOkLoading(true);
              try {
                const result = await r;
                if (!keepOpenOnFalse || result !== false) onClose();
              } catch (e) {
                toast.danger(t<string>("An error occurred:") + (e as Error)?.message);
                console.error(e);
              } finally {
                setOkLoading(false);
              }
            } else if (!keepOpenOnFalse || r !== false) {
              onClose();
            }
          }}
          {...otherProps}
        >
          {children ?? t<string>("Confirm")}
        </Button>,
      );
    }

    return (
      <ModalFooter>
        {simpleFooter.startContent && <div className="mr-auto min-w-0">{simpleFooter.startContent}</div>}
        {elements}
      </ModalFooter>
    );
  };

  const classNames: ModalProps["classNames"] = _.merge({}, classNamesProp);

  if (sizeProp == "2xl") {
    const propsBaseClassName = classNamesProp?.["base"] ?? "";

    classNames["base"] = propsBaseClassName ? `max-w-[80vw] ${propsBaseClassName}` : "max-w-[80vw]";
  }

  return (
    <NextUiModal
      ref={(r: HTMLDivElement | null) => {
        // console.log(domRef.current, r);
        if (domRef.current && !r && !isOpen) {
          // closed
          // there is no such a method likes onDestroyed in nextui v2.3.0
          // console.log('after close', onDestroyed);
          onDestroyed?.();
        }
        domRef.current = r;
      }}
      data-bk-density="standard"
      data-bk-host=""
      data-bk-theme="app"
      {...restProps}
      className={className}
      classNames={classNames}
      scrollBehavior={'inside'}
      size={size}
      isOpen={isOpen}
      // onOpenChange={v => console.log('123456', v)}
      onClose={onClose}
    >
      <ModalContent
        as={restProps["aria-describedby"] ? DialogWithDescription : undefined}
        data-description-id={restProps["aria-describedby"]}
      >
        <ModalHeader className="flex flex-col gap-1">{title}</ModalHeader>
        <ModalBody>{children}</ModalBody>
        {renderFooter()}
      </ModalContent>
    </NextUiModal>
  );
};

export default Modal;
