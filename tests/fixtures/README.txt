transcript_slide_markers.txt, transcript_inline_markers.txt: first pages of real NPTEL transcript PDFs, extracted with `pdftotext -layout`.
transcript_no_markers.txt: transcript_slide_markers.txt with its marker lines deleted.
transcript_one_marker.pdf: a real one-page NPTEL transcript PDF with a single marker.
downloads_*.json: real /api/downloads responses, each list trimmed to three rows.
youtube_auto.json3: first 40 events of a real YouTube auto-caption file.
mismatch_*.txt: first 500 words of real official captions and YouTube auto-captions. 'same' is course 106105242 lesson 42 with its own video; 'shifted' is a misaligned Haskell lesson (course 106106931) with its video, whose official captions belong to another lesson.
