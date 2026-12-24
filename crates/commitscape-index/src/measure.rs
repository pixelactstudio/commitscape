use gix::bstr::ByteSlice;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Measure {
    pub loc: u32,
    pub indent_levels: u32,
    pub indent_mean: f32,
    pub indent_stddev: f32,
}

const DEFAULT_SPACES: u32 = 4;

/// Counts a file's lines and how far each one that is not blank is indented, in steps of whatever the file indents by.
pub fn measure(contents: &[u8]) -> Measure {
    let mut indents: Vec<Indent> = Vec::with_capacity(contents.len() / 32);
    let (mut loc, mut tabbed, mut spaced) = (0u32, 0usize, 0usize);
    let mut left = contents;
    while !left.is_empty() {
        loc += 1;
        let (found, at) = indent(left);
        if let Some(i) = found {
            tabbed += usize::from(i.tabs > 0);
            spaced += usize::from(i.tabs == 0 && i.spaces > 0);
            indents.push(i);
        }
        let rest = left.get(at..).unwrap_or_default();
        let next = rest.find_byte(b'\n').map_or(rest.len(), |end| end + 1);
        left = rest.get(next..).unwrap_or_default();
    }

    let unit = if tabbed >= spaced && tabbed > 0 {
        Unit::Tab
    } else {
        Unit::Spaces(space_unit(&indents))
    };
    let levels: Vec<u32> = indents
        .iter()
        .map(|i| match unit {
            Unit::Tab => i.tabs,
            Unit::Spaces(n) => (i.tabs * DEFAULT_SPACES + i.spaces) / n,
        })
        .collect();

    let total: u32 = levels.iter().sum();
    let n = levels.len() as f32;
    let mean = if levels.is_empty() {
        0.0
    } else {
        total as f32 / n
    };
    let variance = if levels.is_empty() {
        0.0
    } else {
        levels
            .iter()
            .map(|&l| (l as f32 - mean).powi(2))
            .sum::<f32>()
            / n
    };
    Measure {
        loc,
        indent_levels: total,
        indent_mean: mean,
        indent_stddev: variance.sqrt(),
    }
}

#[derive(Debug, Clone, Copy)]
struct Indent {
    tabs: u32,
    spaces: u32,
}

enum Unit {
    Tab,
    Spaces(u32),
}

/// How the line that starts here is indented, None for a blank one, and where in it that was seen.
fn indent(line: &[u8]) -> (Option<Indent>, usize) {
    let mut tabs = 0;
    let mut spaces = 0;
    for (at, &b) in line.iter().enumerate() {
        match b {
            b'\t' if spaces == 0 => tabs += 1,
            b'\t' => spaces += DEFAULT_SPACES,
            b' ' => spaces += 1,
            b'\r' | b'\x0c' | b'\x0b' => {}
            b'\n' => return (None, at),
            _ => return (Some(Indent { tabs, spaces }), at),
        }
    }
    (None, line.len())
}

fn space_unit(indents: &[Indent]) -> u32 {
    let mut counts = [0u32; 9];
    let mut previous = None;
    for w in indents {
        let width = w.tabs * DEFAULT_SPACES + w.spaces;
        if let Some(p) = previous {
            if width > p {
                let step = (width - p) as usize;
                if let Some(c) = counts.get_mut(step) {
                    *c += 1;
                }
            }
        }
        previous = Some(width);
    }
    counts
        .iter()
        .enumerate()
        .skip(1)
        .filter(|(_, &c)| c > 0)
        .max_by_key(|(step, &c)| (c, std::cmp::Reverse(*step)))
        .map(|(step, _)| step as u32)
        .unwrap_or(DEFAULT_SPACES)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;

    const TWO_SPACES: &str = "fn a() {\n  if x {\n    y();\n  }\n}\n";
    const FOUR_SPACES: &str = "fn a() {\n    if x {\n        y();\n    }\n}\n";
    const TABS: &str = "fn a() {\n\tif x {\n\t\ty();\n\t}\n}\n";

    fn measured_line_by_line(contents: &[u8]) -> Measure {
        let body = contents.strip_suffix(b"\n").unwrap_or(contents);
        let lines: Vec<&[u8]> = body.split(|&b| b == b'\n').collect();
        let lines: &[&[u8]] = if contents.is_empty() { &[] } else { &lines };
        let widths: Vec<(u32, u32)> = lines
            .iter()
            .filter(|l| l.iter().any(|b| !b"\t \r\x0b\x0c".contains(b)))
            .map(|line| {
                let (mut tabs, mut spaces) = (0, 0);
                for b in line.iter().take_while(|b| b"\t \r\x0b\x0c".contains(b)) {
                    match b {
                        b'\t' if spaces == 0 => tabs += 1,
                        b'\t' => spaces += 4,
                        b' ' => spaces += 1,
                        _ => {}
                    }
                }
                (tabs, spaces)
            })
            .collect();
        let tabbed = widths.iter().filter(|w| w.0 > 0).count();
        let spaced = widths.iter().filter(|w| w.0 == 0 && w.1 > 0).count();
        let whole: Vec<u32> = widths.iter().map(|w| w.0 * 4 + w.1).collect();
        let steps = |n: u32| {
            let grown = whole.windows(2).filter(|w| w[1] > w[0] && w[1] - w[0] == n);
            grown.count()
        };
        let most = (1..9).map(steps).max().unwrap_or(0);
        let unit = (1..9).find(|&n| most > 0 && steps(n) == most).unwrap_or(4);
        let levels: Vec<u32> = if tabbed >= spaced && tabbed > 0 {
            widths.iter().map(|w| w.0).collect()
        } else {
            whole.iter().map(|w| w / unit).collect()
        };
        let total: u32 = levels.iter().sum();
        let n = levels.len() as f32;
        let mean = if n > 0.0 { total as f32 / n } else { 0.0 };
        let squares = levels.iter().map(|&l| (l as f32 - mean) * (l as f32 - mean));
        let variance = if n > 0.0 {
            squares.sum::<f32>() / n
        } else {
            0.0
        };
        Measure {
            loc: lines.len() as u32,
            indent_levels: total,
            indent_mean: mean,
            indent_stddev: variance.sqrt(),
        }
    }

    #[test]
    fn a_file_measures_what_it_does_line_by_line() {
        const PARTS: &[&[u8]] = &[
            b"\n",
            b"\n",
            b"\n",
            b"x",
            b"    ",
            b"  ",
            b" ",
            b"\t",
            b"\t\t",
            b"\r\n",
            b"\x0c",
            b"let a = b;",
            b"\xff\n",
        ];
        let mut roll = 77u64;
        for count in 0..3000 {
            let mut text = Vec::new();
            for _ in 0..count % 60 {
                roll = roll.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                text.extend_from_slice(PARTS[(roll >> 33) as usize % PARTS.len()]);
            }
            assert_eq!(measure(&text), measured_line_by_line(&text), "{text:?}");
        }
    }

    #[test]
    fn the_same_structure_scores_the_same_in_any_indentation_style() {
        for text in [TWO_SPACES, FOUR_SPACES, TABS] {
            let m = measure(text.as_bytes());
            assert_eq!(m.indent_levels, 4, "{text:?}");
            assert_eq!(m.loc, 5);
            assert!((m.indent_mean - 0.8).abs() < 1e-6);
        }
    }

    #[test]
    fn blank_lines_count_as_lines_but_not_as_indentation() {
        let m = measure(b"a\n\n  \n  b\n");
        assert_eq!(m.loc, 4);
        assert_eq!(m.indent_levels, 1);
        assert!((m.indent_mean - 0.5).abs() < 1e-6);
        assert!((m.indent_stddev - 0.5).abs() < 1e-6);
    }

    #[test]
    fn a_flat_file_has_no_indentation() {
        let m = measure(b"one\ntwo\nthree");
        assert_eq!(m.loc, 3, "no final newline is still three lines");
        assert_eq!(m.indent_levels, 0);
        assert_eq!(m.indent_stddev, 0.0);
    }

    #[test]
    fn alignment_after_tabs_is_not_nesting() {
        let m = measure(b"a(\n\t\t   b\n");
        assert_eq!(m.indent_levels, 2);
    }

    #[test]
    fn windows_line_endings_are_lines_too() {
        assert_eq!(measure(b"a\r\n  b\r\n").loc, 2);
    }

    #[test]
    fn an_empty_file_is_empty() {
        let m = measure(b"");
        assert_eq!((m.loc, m.indent_levels), (0, 0));
    }
}
