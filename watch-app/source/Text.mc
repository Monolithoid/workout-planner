import Toybox.Graphics;
import Toybox.Lang;

// Text helpers: drawText never wraps, so long notes and cues are cut into lines here.

// Cuts the text so that it fits in the width, marking the cut with "..".
function fitText(dc as Dc, str as String, font, width as Number) as String {
    if (dc.getTextWidthInPixels(str, font) <= width) {
        return str;
    }
    var n = str.length();
    while (n > 1 && dc.getTextWidthInPixels(str.substring(0, n) + "..", font) > width) {
        n -= 1;
    }
    return str.substring(0, n) + "..";
}

// Lines no wider than width, cut between words (line breaks of the text are kept).
function wrapText(dc as Dc, str as String, font, width as Number) as Array<String> {
    var lines = [] as Array<String>;
    var line = "";
    var rest = str;
    while (rest.length() > 0) {
        var space = rest.find(" ");
        var br = rest.find("\n");
        var newLine = br != null && (space == null || br < space);
        var cut = newLine ? br : space;
        var word = (cut == null) ? rest : rest.substring(0, cut);
        rest = (cut == null) ? "" : rest.substring(cut + 1, rest.length());
        var longer = line.equals("") ? word : line + " " + word;
        if (!line.equals("") && dc.getTextWidthInPixels(longer, font) > width) {
            lines.add(line);
            longer = word;
        }
        line = longer;
        if (newLine && !line.equals("")) {
            lines.add(line);
            line = "";
        }
    }
    if (!line.equals("")) {
        lines.add(line);
    }
    return lines;
}

// "60" or "62.5"
function fmtKg(kg) as String {
    var f = kg.toFloat();
    return (f == f.toNumber()) ? f.toNumber().toString() : f.format("%.1f");
}

function fmtTime(sec as Number) as String {
    return (sec / 60).toString() + ":" + (sec % 60).format("%02d");
}

// "60 kg x 8", "8 reps", "60 kg x 0:30": set is a dictionary with "reps", "durationSec", "loadKg".
function fmtSet(set as Dictionary) as String {
    var load = set["loadKg"];
    var amount = (set["durationSec"] != null) ? fmtTime(set["durationSec"]) : set["reps"].toString();
    if (load != null && load > 0) {
        return fmtKg(load) + " kg x " + amount;
    }
    return (set["durationSec"] != null) ? amount : amount + " reps";
}
