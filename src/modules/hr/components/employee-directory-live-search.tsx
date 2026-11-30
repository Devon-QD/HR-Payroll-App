"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Search, Users, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DirectoryDesktopOnly,
  DirectoryListCard,
  DirectoryMobileList,
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
import { employmentStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDate } from "@/src/lib/format";
import type { EmployeeDirectoryItem } from "@/src/modules/hr/data/get-employees";
import { directoryHighlightTokens } from "@/src/modules/hr/lib/directory-search-highlight";
import { DIRECTORY_SEARCH_MIN_LENGTH } from "@/src/modules/hr/lib/workforce-category";
import {
  HighlightedCategoryBadge,
  HighlightedQueryText,
} from "./highlighted-query-text";
import { EmployeeDirectoryRow } from "./employee-directory-row";

const SEARCH_DEBOUNCE_MS = 200;

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function displayNameFor(employee: EmployeeDirectoryItem): string {
  return [employee.preferredName ?? employee.firstName, employee.lastName].join(
    " ",
  );
}

type EmployeeDirectoryLiveSearchProps = {
  initialQuery?: string;
  showAllHref: string;
};

type SearchState =
  | { status: "idle" }
  | { status: "loading"; query: string }
  | { status: "ready"; query: string; employees: EmployeeDirectoryItem[] }
  | { status: "error"; query: string };

export function EmployeeDirectoryLiveSearch({
  initialQuery = "",
  showAllHref,
}: EmployeeDirectoryLiveSearchProps) {
  const [query, setQuery] = useState(initialQuery);
  const [search, setSearch] = useState<SearchState>(() =>
    initialQuery.trim().length >= DIRECTORY_SEARCH_MIN_LENGTH
      ? { status: "loading", query: initialQuery.trim() }
      : { status: "idle" },
  );
  const requestIdRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const trimmed = query.trim();
  const canSearch = trimmed.length >= DIRECTORY_SEARCH_MIN_LENGTH;

  useEffect(() => {
    if (!canSearch) {
      requestIdRef.current += 1;
      setSearch({ status: "idle" });
      const url = new URL(window.location.href);
      if (url.searchParams.has("query")) {
        url.searchParams.delete("query");
        window.history.replaceState(null, "", url.pathname + url.search);
      }
      return;
    }

    const requestId = ++requestIdRef.current;
    const timeoutId = window.setTimeout(() => {
      setSearch({ status: "loading", query: trimmed });

      void (async () => {
        try {
          const response = await fetch(
            `/api/people/search?query=${encodeURIComponent(trimmed)}`,
            {
              method: "GET",
              credentials: "same-origin",
              cache: "no-store",
            },
          );

          if (requestId !== requestIdRef.current) {
            return;
          }

          if (!response.ok) {
            setSearch({ status: "error", query: trimmed });
            return;
          }

          const payload = (await response.json()) as {
            employees?: EmployeeDirectoryItem[];
          };
          setSearch({
            status: "ready",
            query: trimmed,
            employees: Array.isArray(payload.employees) ? payload.employees : [],
          });

          const url = new URL(window.location.href);
          url.searchParams.set("query", trimmed);
          url.searchParams.delete("page");
          window.history.replaceState(null, "", url.pathname + url.search);
        } catch {
          if (requestId === requestIdRef.current) {
            setSearch({ status: "error", query: trimmed });
          }
        }
      })();
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timeoutId);
  }, [canSearch, trimmed]);

  const employees =
    canSearch && search.status === "ready" && search.query === trimmed
      ? search.employees
      : [];
  const isLoading =
    canSearch &&
    !(
      (search.status === "ready" || search.status === "error") &&
      search.query === trimmed
    );
  const showResults = canSearch;
  const showEmpty =
    showResults &&
    !isLoading &&
    (search.status === "ready" || search.status === "error") &&
    search.query === trimmed &&
    employees.length === 0;
  const highlightTokens = directoryHighlightTokens(trimmed);

  return (
    <div className="space-y-6">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Name, number, position, or department"
          className="h-11 w-full min-w-0 rounded-lg border border-input bg-transparent py-2 pr-12 pl-9 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9 sm:text-sm"
          aria-label="Search people"
          autoComplete="off"
          autoFocus
        />
        {trimmed ? (
          <button
            type="button"
            className="absolute top-1/2 right-1 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>

      {showResults ? (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="size-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold tracking-wide uppercase">
                Matching people
              </h2>
            </div>
            <span className="text-xs text-muted-foreground">
              {isLoading
                ? "Searching…"
                : `${employees.length} result${employees.length === 1 ? "" : "s"}`}
            </span>
          </div>

          {showEmpty ? (
            <HubEmptyState
              message={`No matches for “${trimmed}”. Try a name, number, position, or department.`}
            />
          ) : null}

          {employees.length > 0 ? (
            <>
              <DirectoryMobileList>
                {employees.map((employee) => {
                  const displayName = displayNameFor(employee);
                  const href = `/people/employees/${employee.id}`;
                  const numberLabel =
                    employee.workforceCategory === "BOARD"
                      ? null
                      : employee.employeeNumber;
                  const departmentLabel =
                    employee.department?.name ?? "Unassigned";

                  return (
                    <DirectoryListCard
                      key={employee.id}
                      href={href}
                      title={
                        <HighlightedQueryText
                          text={displayName}
                          tokens={highlightTokens}
                        />
                      }
                      subtitle={
                        <>
                          <HighlightedQueryText
                            text={departmentLabel}
                            tokens={highlightTokens}
                          />
                          {numberLabel ? (
                            <>
                              {" · "}
                              <HighlightedQueryText
                                text={numberLabel}
                                tokens={highlightTokens}
                              />
                            </>
                          ) : null}
                        </>
                      }
                      meta={
                        employee.workEmail ? (
                          <HighlightedQueryText
                            text={employee.workEmail}
                            tokens={highlightTokens}
                          />
                        ) : undefined
                      }
                      badges={
                        <>
                          <HighlightedCategoryBadge
                            category={employee.workforceCategory}
                            tokens={highlightTokens}
                          />
                          <Badge
                            variant={employmentStatusBadgeVariant(
                              employee.employmentStatus,
                            )}
                          >
                            {label(employee.employmentStatus)}
                          </Badge>
                        </>
                      }
                    />
                  );
                })}
              </DirectoryMobileList>

              <DirectoryDesktopOnly>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm xl:min-w-[900px]">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-3 font-medium">Name</th>
                        <th className="hidden px-3 py-3 font-medium sm:table-cell">
                          Number
                        </th>
                        <th className="px-3 py-3 font-medium">Department</th>
                        <th className="hidden px-3 py-3 font-medium xl:table-cell">
                          Position
                        </th>
                        <th className="hidden px-3 py-3 font-medium lg:table-cell">
                          Type
                        </th>
                        <th className="px-3 py-3 font-medium">Status</th>
                        <th className="hidden px-3 py-3 font-medium lg:table-cell">
                          Hire date
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {employees.map((employee) => {
                        const displayName = displayNameFor(employee);
                        const href = `/people/employees/${employee.id}`;

                        return (
                          <EmployeeDirectoryRow
                            key={employee.id}
                            href={href}
                            label={`View ${displayName}`}
                          >
                            <td className="px-3 py-4">
                              <span className="font-medium group-hover:underline">
                                <HighlightedQueryText
                                  text={displayName}
                                  tokens={highlightTokens}
                                />
                              </span>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <HighlightedCategoryBadge
                                  category={employee.workforceCategory}
                                  tokens={highlightTokens}
                                />
                                <p className="text-xs text-muted-foreground">
                                  {employee.workEmail ? (
                                    <HighlightedQueryText
                                      text={employee.workEmail}
                                      tokens={highlightTokens}
                                    />
                                  ) : (
                                    "No work email"
                                  )}
                                </p>
                              </div>
                            </td>
                            <td className="hidden px-3 py-4 font-mono text-xs sm:table-cell">
                              {employee.workforceCategory === "BOARD" ? (
                                "—"
                              ) : (
                                <HighlightedQueryText
                                  text={employee.employeeNumber}
                                  tokens={highlightTokens}
                                />
                              )}
                            </td>
                            <td className="px-3 py-4">
                              <HighlightedQueryText
                                text={
                                  employee.department?.name ?? "Unassigned"
                                }
                                tokens={highlightTokens}
                              />
                            </td>
                            <td className="hidden px-3 py-4 xl:table-cell">
                              <HighlightedQueryText
                                text={
                                  employee.position?.title ?? "Unassigned"
                                }
                                tokens={highlightTokens}
                              />
                            </td>
                            <td className="hidden px-3 py-4 lg:table-cell">
                              {label(employee.employmentType)}
                            </td>
                            <td className="px-3 py-4">
                              <Badge
                                variant={employmentStatusBadgeVariant(
                                  employee.employmentStatus,
                                )}
                              >
                                {label(employee.employmentStatus)}
                              </Badge>
                            </td>
                            <td className="hidden px-3 py-4 lg:table-cell">
                              {formatDisplayDate(employee.hireDate)}
                            </td>
                          </EmployeeDirectoryRow>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </DirectoryDesktopOnly>
            </>
          ) : null}
        </section>
      ) : (
        <section className="py-14 text-center">
          <Search className="mx-auto size-7 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">Find someone</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
            Type at least 3 letters — name, number, position, or department.
            Matches appear as you type. Click a row to open their profile.
          </p>
          <div className="mt-5">
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href={showAllHref} />}
            >
              <Users />
              Show all
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
