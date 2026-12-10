import Link from "next/link";

type Props = {
  href: string;
  page: number;
  hasNextPage: boolean;
};

export default function PaginationControls({ href, page, hasNextPage }: Props) {
  return (
    <nav className="flex items-center justify-between gap-4" aria-label="Pagination">
      {page > 1 ? (
        <Link className="secondary-button" href={`${href}?page=${page - 1}`}>
          Previous page
        </Link>
      ) : (
        <span className="secondary-button opacity-50" aria-disabled="true">
          Previous page
        </span>
      )}
      <span className="text-sm text-[#5A5A5A]" aria-current="page">Page {page}</span>
      {hasNextPage ? (
        <Link className="secondary-button" href={`${href}?page=${page + 1}`}>
          Next page
        </Link>
      ) : (
        <span className="secondary-button opacity-50" aria-disabled="true">
          Next page
        </span>
      )}
    </nav>
  );
}
