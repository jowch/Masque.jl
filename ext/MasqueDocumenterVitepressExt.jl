module MasqueDocumenterVitepressExt

# DocumenterVitepress ranks PNG above HTML and drops any HTML with a `<script>` from the
# server-rendered page, so a Masque figure there would be a plain picture. With it loaded,
# widgets outside Pluto offer no PNG and show as script-free HTML that mounts itself (#668).
# The switch is for the whole session, so anything else that picks a format by `showable`
# there gets the HTML too; a docs build is the only place both packages are loaded in
# practice, and `show(io, MIME"image/png"(), w)` still writes the PNG.

import DocumenterVitepress
import Masque

function __init__()
    Masque._SCRIPT_FREE_HTML[] = true
    return nothing
end

end
