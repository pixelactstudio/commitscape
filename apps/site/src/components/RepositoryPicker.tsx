import { later } from "@commitscape/ui";
import { Opening } from "@commitscape/ui/ds";
import type { RepositoryPickerProps } from "#/components/RepositoryPickerBox";

const RepositoryPickerBox = later<RepositoryPickerProps>(() =>
  import("#/components/RepositoryPickerBox").then((m) => m.RepositoryPickerBox),
);

/** The dialog that adds a repository to a comparison, fetched when it is first opened. */
export function RepositoryPicker({ open, ...rest }: RepositoryPickerProps) {
  return <Opening open={open}>{(now) => <RepositoryPickerBox {...rest} open={now} />}</Opening>;
}
