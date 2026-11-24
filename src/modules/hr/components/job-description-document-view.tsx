import { cn } from "@/lib/utils";
import type { JobDescriptionDocumentModel } from "@/src/modules/hr/lib/job-description-document";

function MetaValue({ value }: { value: string | string[] }) {
  if (Array.isArray(value)) {
    return (
      <ul className="list-disc space-y-1 pl-5">
        {value.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    );
  }

  return <>{value}</>;
}

export function JobDescriptionDocumentView({
  document,
  className,
}: {
  document: JobDescriptionDocumentModel;
  className?: string;
}) {
  return (
    <article
      className={cn(
        "bg-white px-8 py-10 text-[13.5px] leading-relaxed text-neutral-900 shadow-sm print:px-0 print:py-0 print:shadow-none",
        className,
      )}
    >
      <header className="space-y-1 border-b border-neutral-800 pb-5 text-center">
        <p className="text-sm font-bold tracking-[0.12em] uppercase">
          {document.organizationName}
        </p>
        <p className="text-xs font-semibold tracking-[0.16em] uppercase">
          {document.issuerName}
        </p>
        <h1 className="pt-3 text-lg font-bold tracking-[0.28em] uppercase">
          {document.documentTitle}
        </h1>
      </header>

      <table className="mt-6 w-full border-collapse text-[13.5px]">
        <tbody>
          {document.metaRows.map((row) => (
            <tr key={row.label}>
              <th className="w-[32%] border border-neutral-800 bg-neutral-50 px-3 py-2 text-left align-top font-semibold">
                {row.label}
              </th>
              <td className="border border-neutral-800 px-3 py-2 align-top">
                <MetaValue value={row.value} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-8 space-y-7">
        {document.sections.map((section) => (
          <section key={section.title}>
            <h2 className="border-b border-neutral-800 pb-1 text-sm font-bold tracking-wide uppercase">
              {section.title}
            </h2>

            {section.paragraphs.map((paragraph, index) => (
              <p key={`${section.title}-p-${index}`} className="mt-3 text-justify">
                {paragraph}
              </p>
            ))}

            {section.blocks.map((block, blockIndex) => (
              <div
                key={`${section.title}-block-${blockIndex}`}
                className="mt-3"
              >
                {block.heading ? (
                  <h3 className="font-semibold">{block.heading}</h3>
                ) : null}
                <ul
                  className={cn(
                    "list-disc space-y-1.5 pl-5",
                    block.heading ? "mt-1.5" : null,
                  )}
                >
                  {block.items.map((item, itemIndex) => (
                    <li key={`${section.title}-item-${blockIndex}-${itemIndex}`}>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>

      <section className="mt-10 space-y-6">
        <h2 className="border-b border-neutral-800 pb-1 text-sm font-bold tracking-wide uppercase">
          Approvals
        </h2>
        <div className="grid gap-6 sm:grid-cols-2">
          <p>Supervisor: ______________________________ Date: ____________</p>
          <p>Human Resources: ________________________ Date: ____________</p>
          <p>General Manager: _________________________ Date: ____________</p>
        </div>
      </section>

      <section className="mt-10 space-y-4">
        <h2 className="border-b border-neutral-800 pb-1 text-sm font-bold tracking-wide uppercase">
          Employee Review
        </h2>
        <p className="text-justify">
          I have read the above and understand that this Job Description outlines
          the general duties and responsibilities of the position and is not
          intended to be an exhaustive list of all functions that may be
          assigned. The incumbent may be required to perform other related duties
          consistent with the nature and level of the position, as directed by an
          authorized officer. I have been given a copy of this description.
        </p>
        <p className="pt-4">
          Incumbent&apos;s Signature: _______________________________ Date:
          _______________
        </p>
      </section>
    </article>
  );
}
