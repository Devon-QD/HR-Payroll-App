"use client";

import Link from "next/link";
import { Ellipsis, GraduationCap, Plus, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function EmployeeFileMoreActions({
  employeeId,
}: {
  employeeId: string;
}) {
  const base = `/people/employees/${employeeId}`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type="button" variant="outline" size="icon" />}
      >
        <Ellipsis />
        <span className="sr-only">More file actions</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuItem
          render={<Link href={`${base}/documents/print`} target="_blank" />}
        >
          <Printer />
          Print file pack
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link href={`${base}/training/new`} />}>
          <GraduationCap />
          Add training
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link href={`${base}/documents/new`} />}>
          <Plus />
          New letter
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
