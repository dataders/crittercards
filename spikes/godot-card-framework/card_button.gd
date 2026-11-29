extends Button

var card: Card
var allow_drag: Callable


func _get_drag_data(_at: Vector2) -> Variant:
	if not allow_drag.call(card):
		return null
	var preview := Label.new()
	preview.text = "%s  %s" % [card.card_info.cost, card.card_name]
	preview.add_theme_color_override("font_color", Color("#fff0d4"))
	var backdrop := StyleBoxFlat.new()
	backdrop.bg_color = Color("#172a21")
	backdrop.set_corner_radius_all(5)
	backdrop.content_margin_left = 8
	backdrop.content_margin_right = 8
	backdrop.content_margin_top = 5
	backdrop.content_margin_bottom = 5
	preview.add_theme_stylebox_override("normal", backdrop)
	set_drag_preview(preview)
	return {"card": card, "info": card.card_info}
