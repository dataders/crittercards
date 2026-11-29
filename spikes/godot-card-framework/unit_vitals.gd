extends HBoxContainer

const SHIELD = preload("res://card-art/hud/block.svg")
const POISON = preload("res://card-art/hud/poison.svg")

var show_health_text := true
var health := ProgressBar.new()
var health_fill := StyleBoxFlat.new()
var health_text := Label.new()
var shield := TextureRect.new()
var block_text := Label.new()
var block_badge := HBoxContainer.new()
var poison_badge := HBoxContainer.new()
var poison_text := Label.new()


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_theme_constant_override("separation", 8)
	health.custom_minimum_size = Vector2(54, 20)
	health.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	health.show_percentage = false
	health.mouse_filter = Control.MOUSE_FILTER_IGNORE

	var track := StyleBoxFlat.new()
	track.bg_color = Color("#26191e")
	track.border_color = Color("#89696b")
	track.set_border_width_all(1)
	track.set_corner_radius_all(5)
	health.add_theme_stylebox_override("background", track)
	health_fill.set_corner_radius_all(5)
	health.add_theme_stylebox_override("fill", health_fill)
	add_child(health)

	health_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	health_text.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	health_text.mouse_filter = Control.MOUSE_FILTER_IGNORE
	health_text.add_theme_font_size_override("font_size", 12)
	health.add_child(health_text)
	health_text.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)

	block_badge.mouse_filter = Control.MOUSE_FILTER_IGNORE
	block_badge.custom_minimum_size.x = 40
	block_badge.add_theme_constant_override("separation", 4)
	add_child(block_badge)
	shield.texture = SHIELD
	shield.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	shield.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	shield.custom_minimum_size = Vector2(18, 18)
	shield.mouse_filter = Control.MOUSE_FILTER_IGNORE
	block_badge.add_child(shield)
	block_text.add_theme_font_size_override("font_size", 13)
	block_text.mouse_filter = Control.MOUSE_FILTER_IGNORE
	block_badge.add_child(block_text)

	poison_badge.mouse_filter = Control.MOUSE_FILTER_IGNORE
	poison_badge.add_theme_constant_override("separation", 3)
	add_child(poison_badge)
	var poison_icon := TextureRect.new()
	poison_icon.texture = POISON
	poison_icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	poison_icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	poison_icon.custom_minimum_size = Vector2(18, 18)
	poison_icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	poison_badge.add_child(poison_icon)
	poison_text.add_theme_font_size_override("font_size", 13)
	poison_text.add_theme_color_override("font_color", Color("#a6e483"))
	poison_text.mouse_filter = Control.MOUSE_FILTER_IGNORE
	poison_badge.add_child(poison_text)
	poison_badge.hide()


func update_vitals(who: String, hp: int, max_hp: int, block: int, poison: int = 0) -> void:
	health.max_value = maxi(1, max_hp)
	health.value = hp
	var lethal_poison := hp > 0 and poison >= hp
	health_fill.bg_color = Color("#43612f") if lethal_poison else Color("#a53c47")
	health_text.text = "%d / %d" % [hp, max_hp]
	if lethal_poison:
		health_text.text += " · Lethal poison"
	health_text.visible = show_health_text
	block_text.text = str(block)
	block_badge.modulate.a = 1.0 if block > 0 else 0.55
	poison_text.text = str(poison)
	poison_badge.visible = poison > 0
	accessibility_name = "%s: %d of %d HP, %d Block" % [who, hp, max_hp, block]
	if poison > 0:
		accessibility_name += ", %d Poison" % poison
	if lethal_poison:
		accessibility_name += ", lethal at the next Poison tick"
