import NextLink from "next/link";
import type { ComponentProps } from "react";

import { isDownloadPath } from "@/src/lib/download-path";

/**
 * next/link, except that a file address becomes a plain link. Next.js requests
 * page links in the background while they are on screen, and again on click;
 * for a download that would build the file, log it and, for a bank file, mark
 * it exported before anyone asked for it.
 */
export default function Link(props: ComponentProps<typeof NextLink>) {
  if (typeof props.href === "string" && isDownloadPath(props.href)) {
    const {
      href,
      as: _as,
      replace: _replace,
      scroll: _scroll,
      shallow: _shallow,
      passHref: _passHref,
      prefetch: _prefetch,
      locale: _locale,
      legacyBehavior: _legacyBehavior,
      onNavigate: _onNavigate,
      transitionTypes: _transitionTypes,
      ...anchorProps
    } = props;
    return <a {...anchorProps} href={href} />;
  }
  return <NextLink {...props} />;
}
