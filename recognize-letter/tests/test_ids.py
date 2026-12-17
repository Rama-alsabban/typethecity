from recognize_letter.pipeline import ID_RE, letter_id, make_slug, unique_slugs


def test_slugs():
    assert make_slug("IMG_3811") == "img3811"
    assert make_slug("3225F83E-36DC-4B05-8220-90BD36C7A1C6") == "3225f83e"
    assert make_slug("WhatsApp Image 2026-12-12 at 15.01.25-2") == "wh1501252"
    assert make_slug("WhatsApp Image 2026-12-12 at 15.01.25") == "wh150125"
    for s in ["IMG_0001", "a b_c-d", "WhatsApp Image 2026-12-12 at 15.07.43", "ad062d2b-719e-4692-83cd-3b524018a9b0"]:
        slug = make_slug(s)
        assert slug and "_" not in slug and slug.isalnum() and slug == slug.lower()


def test_unique_slugs_dedupe():
    m = unique_slugs(["IMG_1", "img-1", "IMG 1"])
    assert len(set(m.values())) == 3


def test_letter_id_format():
    assert letter_id("A", False, "img3811", 1) == "Au_img3811_1"
    assert letter_id("E", True, "img3811", 12) == "El_img3811_12"
    assert letter_id("Ñ", False, "img3811", 2) == "Ñu_img3811_2"
    for good in ["Au_img3811_1", "7u_3225f83e_3", "Çl_wh150125_10"]:
        assert ID_RE.match(good)
    for bad in ["A_img3811_1", "Au_img_3811_1", "au_img3811_1", "Au_img3811_0", "AU_img3811_1"]:
        assert not ID_RE.match(bad)
