extends Button

const ENERGY_FILL := Color("#8bd1ff")
const ENERGY_INK := Color("#10253c")
const CARD_COLORS := {
	"attack": Color("#622f37"),
	"support": Color("#244759"),
	"skill": Color("#2d493e"),
}
# Shared across the live hand, drag previews, piles, shops and rewards.
static var artwork_cache: Dictionary = {}

var compact := false
var illustration: TextureRect
var name_label: Label
var cost_label: Label
var type_label: Label
var rules_label: Label


func show_card(info: Dictionary) -> void:
	if illustration == null:
		_build_face()

	var title := str(info.get("name", ""))
	var cost := str(info.get("cost", ""))
	var rules := str(info.get("text", ""))
	var detail := str(info.get("detail", info.get("tooltip", rules)))
	var kind := str(info.get("type", ""))
	var rarity := str(info.get("rarity", ""))
	var metadata := PackedStringArray()
	var categories := PackedStringArray()
	for entry in [kind.capitalize(), rarity]:
		if not entry.is_empty():
			categories.append(entry)
	var count := int(info.get("count", 1))
	if count > 1:
		metadata.append("×%d" % count)

	text = ""
	name_label.text = title
	cost_label.text = cost
	cost_label.visible = not cost.is_empty()
	type_label.text = " · ".join(metadata)
	rules_label.text = rules
	illustration.texture = _artwork(info)
	var energy := "Spends all remaining energy" if cost == "X" else "%s energy" % cost
	var description := "%s\n%s\n%s" % [title, energy, detail] if not cost.is_empty() else "%s\n%s" % [title, detail]
	if not categories.is_empty():
		description += "\n" + " · ".join(categories)
	tooltip_text = description
	accessibility_name = description.replace("\n", ". ")

	var frame := StyleBoxFlat.new()
	frame.bg_color = CARD_COLORS.get(kind, Color("#30443b"))
	frame.border_color = Color("#e6c179") if rarity == "Signature" else Color("#86bee2") if rarity == "Special" else Color("#9eb5a1")
	frame.set_border_width_all(2)
	frame.set_corner_radius_all(7)
	add_theme_stylebox_override("normal", frame)
	add_theme_stylebox_override("disabled", frame)
	var lit := frame.duplicate() as StyleBoxFlat
	lit.bg_color = frame.bg_color.lightened(0.18)
	add_theme_stylebox_override("hover", lit)
	add_theme_stylebox_override("pressed", lit)
	var focus := frame.duplicate() as StyleBoxFlat
	focus.bg_color = Color.TRANSPARENT
	focus.border_color = ENERGY_FILL
	focus.set_border_width_all(3)
	add_theme_stylebox_override("focus", focus)


func _make_drag_preview(at: Vector2) -> Control:
	var preview := Control.new()
	preview.mouse_filter = Control.MOUSE_FILTER_IGNORE
	preview.z_index = 100

	# Godot moves the preview root to the pointer. Preserve where the player grabbed the card.
	var face := duplicate(0) as Button
	face.position = -at
	face.focus_mode = Control.FOCUS_NONE
	face.mouse_filter = Control.MOUSE_FILTER_IGNORE
	face.modulate = Color.WHITE
	face.tooltip_text = ""
	preview.add_child(face)
	return preview


func _build_face() -> void:
	clip_contents = true
	var dimensions := Vector2(94, 126) if compact else Vector2(112, 152)
	custom_minimum_size = dimensions
	size = dimensions
	name_label = _label("Title", Vector2(27, 4), Vector2(dimensions.x - 31, 23), 10 if compact else 11)
	name_label.max_lines_visible = 2
	var title_font := name_label.get_theme_font("font")
	var title_font_size := name_label.get_theme_font_size("font_size")
	name_label.size.y = ceilf(title_font.get_height(title_font_size)) * name_label.max_lines_visible
	illustration = TextureRect.new()
	illustration.name = "Illustration"
	illustration.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	illustration.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	illustration.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(illustration)
	var art_top := name_label.position.y + name_label.size.y + 1.0
	var art_bottom := 67.0 if compact else 79.0
	illustration.position = Vector2(5, art_top)
	illustration.size = Vector2(dimensions.x - 10, art_bottom - art_top)

	cost_label = _label("Cost", Vector2(5, 5), Vector2(19, 19), 13)
	style_energy_badge(cost_label)
	type_label = _label("Rarity", Vector2(5, illustration.position.y + illustration.size.y + 2), Vector2(dimensions.x - 10, 13), 9)
	type_label.add_theme_color_override("font_color", Color("#c9e2dc"))
	var text_y := type_label.position.y + 14
	rules_label = _label("Description", Vector2(5, text_y), Vector2(dimensions.x - 10, dimensions.y - text_y - 4), 9 if compact else 11)
	rules_label.max_lines_visible = 4
	var divider := ColorRect.new()
	divider.position = Vector2(5, text_y - 1)
	divider.size = Vector2(dimensions.x - 10, 1)
	divider.color = Color("#9bb3a5")
	divider.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(divider)


func _label(node_name: String, origin: Vector2, dimensions: Vector2, font_size: int) -> Label:
	var label := Label.new()
	label.name = node_name
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	label.clip_text = true
	label.add_theme_font_size_override("font_size", font_size)
	label.add_theme_constant_override("line_spacing", 0)
	add_child(label)
	label.position = origin
	label.size = dimensions
	return label


static func style_energy_badge(label: Label) -> void:
	var badge := StyleBoxFlat.new()
	badge.bg_color = ENERGY_FILL
	badge.set_corner_radius_all(32)
	label.add_theme_stylebox_override("normal", badge)
	label.add_theme_color_override("font_color", ENERGY_INK)
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE


static func _artwork(info: Dictionary) -> Texture2D:
	var id := str(info.get("id", "")).trim_suffix("+")
	var path := "res://card-art/%s.webp" % id
	if not ResourceLoader.exists(path):
		path = "res://assets/%s.webp" % str(info.get("art", ""))
	if not artwork_cache.has(path):
		artwork_cache[path] = load(path) if ResourceLoader.exists(path) else null
	return artwork_cache[path]
