extends "res://card_face.gd"

var card: Card
var allow_drag: Callable
var dragging := false
var saved_tooltip := ""


func _init() -> void:
	compact = true


func _get_drag_data(at: Vector2) -> Variant:
	if not allow_drag.call(card):
		return null
	set_drag_preview(_make_drag_preview(at))
	dragging = true
	saved_tooltip = tooltip_text
	tooltip_text = ""
	modulate.a = 0.38
	return card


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


func _notification(what: int) -> void:
	if what == NOTIFICATION_DRAG_END and dragging:
		dragging = false
		tooltip_text = saved_tooltip
		modulate.a = 1.0
