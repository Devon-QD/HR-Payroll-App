"use client";

import { useEffect } from "react";

import { recordAnnouncementOpened } from "@/src/modules/communication/announcements/actions/manage-announcements";

/** Tracking only: tells authors the announcement was opened. */
export function AnnouncementOpened({ announcementId }: { announcementId: string }) {
  useEffect(() => {
    void recordAnnouncementOpened(announcementId);
  }, [announcementId]);
  return null;
}
