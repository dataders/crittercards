extends "res://battle.gd"

const RunUI = preload("res://run_ui.gd")
const CardFace = preload("res://card_face.gd")
const IntentIcon = preload("res://intent_icon.gd")
const UnitVitals = preload("res://unit_vitals.gd")
const INSPECTION_TITLES := {
	"draw": "Draw pile",
	"discard": "Discard pile",
	"deck": "Run deck",
}

const SKIN_COLORS := {
	"gold": Color("#ffd48a"),
	"diamond": Color("#b4edff"),
}
const SKIN_SHADERS := {
	"shiny": preload("res://invert.gdshader"),
	"rainbow": preload("res://rainbow.gdshader"),
}
const AREA_ART := [
	preload("res://assets/hollow-battle.webp"),
	preload("res://assets/drowned-canopy-battle.webp"),
	preload("res://assets/thorn-court-battle.webp"),
]
var bridge: JavaScriptObject
var callback: JavaScriptObject
var rivals := HBoxContainer.new()
var run_ui := RunUI.new()
var inspections: Dictionary = {}
var battle_items: Array[CanvasItem] = []
var player_drop := Control.new()
var companion_sprite: TextureRect
var preview_face := CardFace.new()
var preview_source: Control
var potion_row := HBoxContainer.new()
var forecast_panel := StyleBoxFlat.new()
var player_vitals := UnitVitals.new()
var last_rivals: Array = []
var last_potions: Array = []
var has_combat := false
var is_targeting := false
var reduced_motion := false
var portraits := {}
var skin_materials := {}
var compact_layout := false
var touch_cards := Control.new()
var touch_entries: Array = []
var inspect_timer := Timer.new()
var card_preview := ColorRect.new()
var preview_panel := PanelContainer.new()
var preview_title := Label.new()
var preview_text := Label.new()
var preview_close := Button.new()
var held_index := -1
var held_kind := ""
var companion_entry: Dictionary = {}
var hold_start := Vector2.ZERO
var hold_cancelled := false
var held_card: Dictionary = {}
var touch_drag_preview: Control
var highlighted_drop: Control
var touch_hand_tween: Tween


func _ready() -> void:
	if not OS.has_feature("web"):
		get_tree().change_scene_to_file.call_deferred("res://battle.tscn")
		return
	var browser := JavaScriptBridge.get_interface("window")
	bridge = browser.parent.crittercardsGodot
	if bridge == null:
		get_tree().change_scene_to_file.call_deferred("res://battle.tscn")
		return
	_mount_battle()
	callback = JavaScriptBridge.create_callback(_receive)
	bridge.attachView(callback)


func _mount_battle() -> void:
	_setup_scene()
	for key in ["draft", "skip", "restart", "target"]:
		buttons[key].hide()
	labels.enemy.hide()
	bramble.hide()
	hand.max_hand_size = 15
	discard.card_face_up = false
	discard.max_stack_display = draw_pile.max_stack_display
	discard.stack_display_gap = draw_pile.stack_display_gap
	_make_label("discard_title", "Discard pile", 17)
	_make_button("companion", "Companion", _input_action.bind("companion"))
	_make_button("deck_view", "Deck", _input_action.bind("deck"))
	_make_label("energy", "", 20)
	CardFace.style_energy_badge(labels.energy)
	_make_label("incoming", "", 14)
	labels.incoming.mouse_filter = Control.MOUSE_FILTER_PASS
	_make_label("self_drop_hint", "Drop here to play", 15)
	labels.self_drop_hint.mouse_filter = Control.MOUSE_FILTER_IGNORE
	labels.title.add_theme_font_size_override("font_size", 24)
	labels.title.clip_text = true
	player_drop.mouse_filter = Control.MOUSE_FILTER_PASS
	player_drop.set_drag_forwarding(Callable(), _can_drop_on_player, _drop_on_player)
	add_child(player_drop)
	companion_sprite = _picture(null)
	for pile in ["draw", "discard"]:
		_make_button(pile + "_pile", "", _input_action.bind(pile))
		var area: Button = buttons[pile + "_pile"]
		area.flat = true
		area.tooltip_text = "Inspect " + pile + " pile"
		area.accessibility_name = area.tooltip_text
		area.z_index = 25
	rivals.add_theme_constant_override("separation", 8)
	potion_row.add_theme_constant_override("separation", 5)
	potion_row.alignment = BoxContainer.ALIGNMENT_CENTER
	forecast_panel.bg_color = Color("#172735")
	forecast_panel.set_corner_radius_all(5)
	forecast_panel.content_margin_left = 5
	forecast_panel.content_margin_right = 5
	forecast_panel.content_margin_top = 3
	forecast_panel.content_margin_bottom = 3
	add_child(rivals)
	add_child(potion_row)
	add_child(touch_cards)
	touch_cards.hide()
	_setup_card_preview()
	add_child(player_vitals)
	battle_items.assign([hudson, companion_sprite, player_drop, player_vitals, rivals, potion_row,
		labels.title, labels.player, labels.status, labels.energy, labels.incoming, labels.self_drop_hint,
		buttons.turn, buttons.companion, buttons.draw_pile, buttons.discard_pile, buttons.deck_view])
	add_child(run_ui)
	run_ui.z_index = 40
	run_ui.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	run_ui.action_requested.connect(_on_run_action)
	run_ui.modal_changed.connect(_on_run_modal_changed)
	resized.connect(_layout)
	_layout()
	_set_battle_visible()


func _layout() -> void:
	super._layout()
	if compact_layout:
		_layout_touch()
		return
	var center := size.x / 2.0
	var floor_y := size.y
	var arena_y := clampf((floor_y - 620.0) * 0.25 + 112.0, 112.0, 242.0)
	var player_x := size.x * 0.18
	var player_width := minf(size.x * 0.31, 285.0)
	var rival_width := minf(size.x * 0.63, 768.0)
	_place(labels.title, Vector2(center, 70), Vector2(size.x - 220, 40))
	_place(buttons.deck_view, Vector2(56, 70), Vector2(88, 40))
	_place(hudson, Vector2(player_x, arena_y + 27), Vector2(115, 92))
	_place(companion_sprite, Vector2(player_x + 55, arena_y + 75), Vector2(50, 46))
	_place(player_drop, Vector2(player_x, arena_y + 20), Vector2(player_width, 148))
	_place(labels.self_drop_hint, Vector2(player_x, arena_y), Vector2(player_width, 22))
	_place(labels.player, Vector2(player_x, arena_y + 119), Vector2(player_width, 26))
	_place(player_vitals, Vector2(player_x, arena_y + 148), Vector2(player_width, 20))
	_place(labels.incoming, Vector2(player_x, arena_y + 173), Vector2(player_width, 22))
	_place(rivals, Vector2(size.x * 0.66, arena_y), Vector2(rival_width, 204))
	_place(potion_row, Vector2(center, floor_y - 289), Vector2(minf(size.x - 24, 590), 43))
	_place(labels.energy, Vector2(center - 96, floor_y - 243), Vector2(32, 32))
	_place(labels.status, Vector2(center + 18, floor_y - 243), Vector2(200, 32))
	_place(buttons.companion, Vector2(center - 117, floor_y - 61), Vector2(minf(size.x * 0.34, 226), 46))
	_place(buttons.turn, Vector2(center + 89, floor_y - 61), Vector2(150, 46))
	_place(buttons.draw_pile, Vector2(62, floor_y - 255), Vector2(100, 225))
	_place(buttons.discard_pile, Vector2(size.x - 62, floor_y - 255), Vector2(100, 225))
	_place(labels.discard_title, Vector2(size.x - 62, labels.draw_title.position.y), Vector2(110, 25))
	hand.max_hand_spread = clampf(size.x - 302, 288, 715)
	hand.update_card_ui()


func _layout_touch() -> void:
	var center := size.x / 2.0
	var width := size.x - 32.0
	var footer_y := size.y - 92.0
	var potion_space := 60.0 if not last_potions.is_empty() else 0.0
	var hand_top := maxf(333.0 + potion_space, footer_y - minf(360.0, size.y * 0.36))
	var hand_height := maxf(84.0, footer_y - hand_top - 8.0)
	_place(labels.title, Vector2(center, 68), Vector2(width - 170, 39))
	_place(buttons.deck_view, Vector2(56, 68), Vector2(85, 42))
	_place(hudson, Vector2(79, 105), Vector2(64, 62))
	_place(companion_sprite, Vector2(109, 134), Vector2(37, 37))
	_place(player_drop, Vector2(94, 104), Vector2(124, 66))
	_place(labels.self_drop_hint, Vector2(center, 156), Vector2(160, 21))
	_place(labels.player, Vector2(center, 108), Vector2(width - 145, 24))
	_place(player_vitals, Vector2(center, 134), Vector2(minf(width - 190, 260), 22))
	_place(labels.incoming, Vector2(size.x - 108, 139), Vector2(188, 22))
	_place(rivals, Vector2(center, 179), Vector2(width, 149))
	for target: Button in rivals.get_children():
		var forecast: Label = target.get_meta("forecast_label")
		_set_forecast(forecast, forecast.get_meta("forecast_source"))
	_place(potion_row, Vector2(center, hand_top - 58), Vector2(width, 52))
	_place(labels.energy, Vector2(center - 95, hand_top - potion_space - 29), Vector2(28, 28))
	_place(labels.status, Vector2(center + 16, hand_top - potion_space - 29), Vector2(202, 28))
	_place(touch_cards, Vector2(center, hand_top), Vector2(width, hand_height))
	_fit_touch_cards()
	var lane := width / 4.0
	for index in range(4):
		var key: String = ["draw_pile", "discard_pile", "companion", "turn"][index]
		_place(buttons[key], Vector2(16.0 + lane * (index + 0.5), footer_y), Vector2(lane - 6.0, 82))


func _set_compact_layout(enabled: bool) -> void:
	if compact_layout == enabled:
		return
	compact_layout = enabled
	_cancel_hold()
	card_preview.hide()
	for zone in [hand, draw_pile, discard]:
		if enabled:
			zone.clear_cards()
	_set_battle_visible()
	for key in ["draw_pile", "discard_pile", "companion", "turn"]:
		buttons[key].add_theme_font_size_override("font_size", 22 if enabled else 16)
		buttons[key].autowrap_mode = TextServer.AUTOWRAP_WORD_SMART if enabled else TextServer.AUTOWRAP_OFF
	buttons.draw_pile.flat = not enabled
	buttons.discard_pile.flat = not enabled
	buttons.draw_pile.text = ""
	buttons.discard_pile.text = ""
	last_rivals = []
	last_potions = []
	_layout()


func _render_touch_hand(entries: Array) -> void:
	if touch_entries.size() != entries.size():
		if touch_hand_tween and touch_hand_tween.is_valid():
			touch_hand_tween.kill()
		touch_cards.modulate.a = 1.0
		if not reduced_motion:
			touch_cards.modulate.a = 0.78
			touch_hand_tween = create_tween()
			touch_hand_tween.tween_property(touch_cards, "modulate:a", 1.0, 0.16)
	touch_entries = entries
	while touch_cards.get_child_count() < entries.size():
		var card := CardFace.new()
		card.pressed.connect(_input_action.bind("card", touch_cards.get_child_count()))
		touch_cards.add_child(card)
	for index in touch_cards.get_child_count():
		var card: CardFace = touch_cards.get_child(index)
		card.visible = index < entries.size()
		if not card.visible:
			continue
		var info: Dictionary = entries[index]
		card.show_card(info)
		card.disabled = not info.enabled
		card.modulate = Color("#ffe3a4") if info.get("selected", false) else (Color("#a9b6b8") if card.disabled else Color.WHITE)


func _fit_touch_cards() -> void:
	var count := touch_entries.size()
	if count == 0:
		return
	var width := touch_cards.size.x
	var height := touch_cards.size.y
	var columns := mini(count, maxi(4, floori(width / 145.0)))
	if columns == 4 and count > 12:
		columns = 5
	var rows := ceili(float(count) / columns)
	var tile := Vector2((width - (columns - 1) * 8.0) / columns, (height - (rows - 1) * 8.0) / rows)
	for index in count:
		var card: CardFace = touch_cards.get_child(index)
		var ratio := minf(tile.x / card.size.x, tile.y / card.size.y)
		var origin := Vector2(index % columns, floori(float(index) / columns)) * (tile + Vector2(8, 8))
		card.scale = Vector2.ONE * ratio
		card.position = origin + (tile - card.size * ratio) / 2.0


func _setup_card_preview() -> void:
	inspect_timer.one_shot = true
	inspect_timer.wait_time = 0.45
	inspect_timer.timeout.connect(_show_held_preview)
	add_child(inspect_timer)
	card_preview.color = Color(0.02, 0.06, 0.04, 0.82)
	card_preview.mouse_filter = Control.MOUSE_FILTER_STOP
	card_preview.z_index = 60
	add_child(card_preview)
	card_preview.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var center := CenterContainer.new()
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	card_preview.add_child(center)
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var background := StyleBoxFlat.new()
	background.bg_color = Color("#192d22")
	background.border_color = Color("#a1b49f")
	background.set_border_width_all(2)
	background.set_corner_radius_all(12)
	background.content_margin_left = 24
	background.content_margin_right = 24
	background.content_margin_top = 20
	background.content_margin_bottom = 20
	preview_panel.add_theme_stylebox_override("panel", background)
	center.add_child(preview_panel)
	var content := VBoxContainer.new()
	content.add_theme_constant_override("separation", 16)
	preview_panel.add_child(content)
	for label in [preview_title, preview_text]:
		label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		content.add_child(label)
	var sample := CenterContainer.new()
	sample.mouse_filter = Control.MOUSE_FILTER_IGNORE
	content.add_child(sample)
	sample.add_child(preview_face)
	preview_face.mouse_filter = Control.MOUSE_FILTER_IGNORE
	preview_face.focus_mode = Control.FOCUS_NONE
	preview_title.add_theme_font_size_override("font_size", 31)
	preview_text.add_theme_font_size_override("font_size", 25)
	preview_close.text = "Close"
	preview_close.custom_minimum_size.y = 88
	preview_close.add_theme_font_size_override("font_size", 24)
	preview_close.pressed.connect(_close_preview)
	content.add_child(preview_close)
	card_preview.hide()


func _show_held_preview() -> void:
	if held_index < 0 or hold_cancelled:
		return
	var entries := _hold_entries(held_kind)
	if held_index >= entries.size():
		return
	var info: Dictionary = entries[held_index]
	var is_card := held_kind == "card"
	if is_card:
		preview_face.show_card(info)
	_show_preview(str(info.name), str(info.get("detail", info.get("tooltip", info.text))), is_card, _hold_control(held_kind, held_index))


func _show_preview(title: String, detail: String, use_card: bool, origin: Control) -> void:
	preview_source = origin
	preview_face.visible = use_card
	preview_title.text = title
	preview_text.text = detail
	preview_panel.custom_minimum_size.x = minf(560.0, size.x - 48.0)
	card_preview.show()
	preview_close.grab_focus()


func _close_preview() -> void:
	card_preview.hide()
	if is_instance_valid(preview_source) and preview_source.is_visible_in_tree():
		preview_source.grab_focus()
	preview_source = null


func _cancel_hold() -> void:
	if is_instance_valid(touch_drag_preview):
		touch_drag_preview.hide()
		touch_drag_preview.queue_free()
		touch_drag_preview = null
		_show_drag_targets({})
	_set_drop_highlight(null)
	inspect_timer.stop()
	held_card = {}
	held_index = -1
	held_kind = ""
	hold_cancelled = false


func _start_hold(kind: String, index: int, position: Vector2) -> void:
	held_index = index
	held_kind = kind
	held_card = touch_entries[index].duplicate(true) if kind == "card" else {}
	hold_start = position
	hold_cancelled = false
	inspect_timer.start()
	get_viewport().set_input_as_handled()


func _input(event: InputEvent) -> void:
	if not has_combat or run_ui.has_modal():
		return
	if not compact_layout:
		if event is InputEventMouseMotion and get_viewport().gui_is_dragging():
			_set_drop_highlight(_drop_target_at(event.position, _desktop_drag_info(get_viewport().gui_get_drag_data())))
		return
	if event is InputEventMouseMotion and held_index >= 0 and not card_preview.visible:
		_move_held_pointer(event.position)
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if not event.pressed and held_index >= 0:
			_release_held_pointer(event.position)
		elif event.pressed and held_index < 0 and not card_preview.visible:
			for kind in ["companion", "potion", "card"]:
				for index in _hold_entries(kind).size():
					if _hold_control(kind, index).get_global_rect().has_point(event.position):
						_start_hold(kind, index, event.position)
						return


func _move_held_pointer(position: Vector2) -> void:
	if not hold_cancelled and position.distance_to(hold_start) > 20.0:
		hold_cancelled = true
		inspect_timer.stop()
		if _touch_drag_info().is_empty():
			return
		var source: CardFace = _hold_control("card", held_index)
		var dimensions := source.size * source.scale
		touch_drag_preview = source._make_drag_preview(Vector2(dimensions.x * 0.5, dimensions.y + 12.0))
		add_child(touch_drag_preview)
		_show_drag_targets(held_card)
	if is_instance_valid(touch_drag_preview):
		touch_drag_preview.global_position = position
		_set_drop_highlight(_drop_target_at(position, _touch_drag_info()))
		get_viewport().set_input_as_handled()


func _release_held_pointer(position: Vector2) -> void:
	var index := held_index
	var kind := held_kind
	var entries := _hold_entries(kind)
	var tap := not hold_cancelled and not card_preview.visible and index < entries.size()
	var info := _touch_drag_info()
	var target := _drop_target_at(position, info) if is_instance_valid(touch_drag_preview) else null
	_cancel_hold()
	get_viewport().set_input_as_handled()
	if target != null:
		_input_action("drag", index, int(target.get_meta("index", -1)), str(info.id))
	elif tap and _hold_control(kind, index).get_global_rect().has_point(position) and entries[index].get("enabled", true):
		_input_action(kind, index)


func _touch_drag_info() -> Dictionary:
	if held_kind != "card" or held_index < 0 or held_index >= touch_entries.size():
		return {}
	var current: Dictionary = touch_entries[held_index]
	if not held_card.get("enabled", false) or not current.get("enabled", false) or current.id != held_card.id:
		return {}
	return held_card


func _hold_entries(kind: String) -> Array:
	match kind:
		"card": return touch_entries
		"potion": return last_potions
		"companion": return [companion_entry] if not companion_entry.is_empty() else []
	return []


func _hold_control(kind: String, index: int) -> Control:
	match kind:
		"card": return touch_cards.get_child(index)
		"potion": return potion_row.get_child(index)
	return buttons.companion


func _receive(args: Array) -> void:
	var model: Variant = JSON.parse_string(args[0])
	if model is Dictionary:
		# A snapshot can arrive during a Godot input callback.
		_apply_model.call_deferred(model)


func _apply_model(model: Dictionary) -> void:
	var was_active := has_combat
	has_combat = model.get("active", false)
	inspections = model.get("inspections", {})
	if was_active != has_combat:
		_set_battle_visible()
	if has_combat:
		_update_battle(model)
	elif was_active:
		_cancel_hold()
		_close_preview()
		is_targeting = false
		for zone in [hand, draw_pile, discard]:
			zone.clear_cards()
		last_rivals.clear()
		last_potions.clear()
	run_ui.render(model.get("run_ui", {}))
	if has_combat and not was_active and get_viewport().gui_get_focus_owner() == null:
		buttons.turn.grab_focus()


func _update_battle(model: Dictionary) -> void:
	_set_compact_layout(model.get("compact", false))
	var was_targeting := is_targeting
	is_targeting = model.get("targeting", false)
	reduced_motion = model.get("reducedMotion", false)
	battle_background.texture = AREA_ART[clampi(int(model.get("area", 0)), 0, AREA_ART.size() - 1)]
	var player: Dictionary = model.player
	labels.title.text = model.title
	labels.player.text = player.name
	player_vitals.update_vitals(player.name, int(player.hp), int(player.maxHp), int(player.block))
	labels.energy.text = str(int(model.energy))
	var reserve := int(model.get("reserveEnergy", 0))
	var energy_text := "Energy (+%d next turn)" % reserve if reserve > 0 else "Energy"
	labels.status.text = "%s · Round %d%s" % [energy_text, int(model.round), "" if model.enabled else " · Waiting"]
	labels.status.tooltip_text = str(model.get("targetingHint", "")) if is_targeting else ""
	hudson.texture = _portrait(player.animal, player.skin)
	_apply_skin(hudson, player.skin)
	_render_incoming(model.get("incoming"))
	_render_companion(model)

	if last_rivals != model.rivals:
		last_rivals = model.rivals.duplicate(true)
		_render_rivals(last_rivals)
	for target: Button in rivals.get_children():
		_set_target_glow(target, is_targeting and not target.disabled)
	if is_targeting and not was_targeting:
		for target: Button in rivals.get_children():
			if not target.disabled:
				target.grab_focus()
				break
	if last_potions != model.potions:
		if held_kind == "potion":
			hold_cancelled = true
			inspect_timer.stop()
		last_potions = model.potions.duplicate(true)
		_render_potions(last_potions)
	potion_row.visible = not last_potions.is_empty()
	for index in last_potions.size():
		potion_row.get_child(index).disabled = not last_potions[index].get("enabled", model.enabled)

	if compact_layout:
		if held_index >= 0 and held_kind == "card" and (held_index >= model.hand.size()
			or held_card.id != model.hand[held_index].id
			or (held_card.get("enabled", false) and not model.hand[held_index].enabled)):
			_cancel_hold()
		_render_touch_hand(model.hand)
		_layout_touch()
		if is_instance_valid(touch_drag_preview):
			_show_drag_targets(_touch_drag_info())
		buttons.draw_pile.text = "Draw %s" % int(model.draw)
		buttons.discard_pile.text = "Discard %s" % model.discard.size()
	else:
		var backs: Array = []
		for index in range(int(model.draw)):
			backs.append({"id": "_back", "index": index, "name": "", "cost": "", "text": "", "enabled": false})
		_sync_zones(model.hand, model.discard, backs)
	labels.draw.text = _pile_count(int(model.draw))
	labels.discard.text = _pile_count(model.discard.size())
	buttons.turn.disabled = not model.enabled
	if get_viewport().gui_is_dragging():
		_show_drag_targets(_desktop_drag_info(get_viewport().gui_get_drag_data()))


func _set_battle_visible() -> void:
	for item in battle_items:
		item.visible = has_combat
	for zone in [hand, draw_pile, discard]:
		zone.visible = has_combat and not compact_layout
	for key in ["draw_title", "draw", "discard_title", "discard"]:
		labels[key].visible = has_combat and not compact_layout
	touch_cards.visible = has_combat and compact_layout
	labels.self_drop_hint.hide()


func _render_incoming(incoming: Variant) -> void:
	labels.incoming.hide()
	if not incoming is Dictionary:
		return
	labels.incoming.show()
	labels.incoming.text = "End turn · %d HP loss" % int(incoming.hpLoss)
	labels.incoming.tooltip_text = "%d incoming damage after effects and matchups. Current Block absorbs %d." % [int(incoming.incoming), int(incoming.blocked)]


func _render_companion(model: Dictionary) -> void:
	var move: Variant = model.get("companionMove")
	var button: Button = buttons.companion
	button.visible = move is Dictionary
	companion_sprite.visible = button.visible
	if not move is Dictionary:
		companion_entry = {}
		return
	var animal := str(model.get("companionAnimal", ""))
	companion_sprite.texture = _portrait(animal, null) if not animal.is_empty() else null
	var status := "Used this round" if move.used else ("Choose a rival" if move.selected else "Free · Once per round")
	button.text = "%s · %s" % [model.get("companionName", "Companion"), move.name]
	button.tooltip_text = "%s\n%s" % [status, move.detail]
	button.accessibility_name = "%s. %s. %s" % [button.text, status, move.detail]
	companion_entry = {"name": button.text, "text": button.tooltip_text, "enabled": model.companion}
	button.disabled = not model.companion
	button.modulate = Color("#ffe3a4") if move.selected else Color.WHITE


func _on_run_action(id: String, values: Dictionary) -> void:
	if bridge != null:
		bridge.input("ui_action", id, JSON.stringify(values))



func _on_run_modal_changed(open: bool) -> void:
	if open:
		_cancel_hold()
		card_preview.hide()


func _pile_count(count: int) -> String:
	return "%s %s" % [count, "card" if count == 1 else "cards"]


func _portrait(id: String, skin: Variant) -> Texture2D:
	var folder := "glitched/" if skin == "glitched" else ""
	var path := "res://assets/%s%s.webp" % [folder, id]
	if not portraits.has(path):
		portraits[path] = load(path) if ResourceLoader.exists(path) else null
	return portraits[path]


func _apply_skin(control: Control, skin: Variant) -> void:
	control.modulate = SKIN_COLORS.get(skin, Color.WHITE)
	if SKIN_SHADERS.has(skin) and not skin_materials.has(skin):
		var material_override := ShaderMaterial.new()
		material_override.shader = SKIN_SHADERS[skin]
		skin_materials[skin] = material_override
	control.material = skin_materials.get(skin)


func _render_rivals(entries: Array) -> void:
	var focus_owner := get_viewport().gui_get_focus_owner()
	var focused_index := -1
	var highlighted_index := -1
	for child: Button in rivals.get_children():
		if child == highlighted_drop:
			highlighted_index = int(child.get_meta("index", -1))
			_set_drop_highlight(null)
		if child == focus_owner:
			focused_index = int(child.get_meta("index", -1))
		rivals.remove_child(child)
		child.queue_free()
	for rival: Dictionary in entries:
		var target := _add_rival(rival)
		if target.get_meta("index") == highlighted_index and not target.disabled:
			_set_drop_highlight(target)
		if target.get_meta("index") == focused_index and not target.disabled:
			target.grab_focus()


func _add_rival(rival: Dictionary) -> Button:
	var target := Button.new()
	var index := int(rival.index)
	target.set_meta("index", index)
	target.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	target.custom_minimum_size.y = 146 if compact_layout else 204
	target.disabled = int(rival.hp) <= 0
	target.pressed.connect(_select_rival.bind(target, rival.name, index))
	target.set_drag_forwarding(Callable(), _can_drag_to.bind(index), _drag_to.bind(index))
	rivals.add_child(target)
	var column := VBoxContainer.new()
	column.mouse_filter = Control.MOUSE_FILTER_IGNORE
	column.add_theme_constant_override("separation", 1)
	target.add_child(column)
	column.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT, Control.PRESET_MODE_MINSIZE, 5)

	var intent_row := HBoxContainer.new()
	intent_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	intent_row.alignment = BoxContainer.ALIGNMENT_CENTER
	column.add_child(intent_row)
	var icon := IntentIcon.new()
	icon.kind = str(rival.get("intentType", ""))
	icon.custom_minimum_size = Vector2(17, 20)
	icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	intent_row.add_child(icon)
	var intent_copy := str(rival.intent)
	if icon.kind == "attack" and rival.get("intentAmount") != null:
		intent_copy = str(rival.intentAmount)
	var intent := _rival_label(intent_copy, 13, Color("#ffdda0"))
	intent.name = "Intent"
	intent.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	intent_row.add_child(intent)

	var sprite := TextureRect.new()
	sprite.texture = _portrait(rival.animal, rival.get("skin"))
	sprite.custom_minimum_size = Vector2(0, 37 if compact_layout else 60)
	sprite.mouse_filter = Control.MOUSE_FILTER_IGNORE
	sprite.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	sprite.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	_apply_skin(sprite, rival.get("skin"))
	column.add_child(sprite)
	column.add_child(_rival_label(rival.name, 15))
	var vitals := UnitVitals.new()
	column.add_child(vitals)
	vitals.update_vitals(rival.name, int(rival.hp), int(rival.maxHp), int(rival.block), int(rival.get("poison", 0)))

	var matchup := _matchup_text(rival)
	var matchup_label := _rival_label(matchup, 12, Color("#ccdeed"))
	matchup_label.name = "Matchup"
	column.add_child(matchup_label)
	# Matchups have their own line including the percentage. Show only other effects here.
	var statuses: Array = rival.get("statuses", []).filter(func(effect: Dictionary) -> bool: return effect.get("key") != "matchup")
	var status := _rival_label(_status_text(statuses), 12, Color("#c8e6ad"))
	status.name = "Statuses"
	column.add_child(status)
	var forecast := _rival_label("", 13, Color("#ffdda0"))
	forecast.name = "DamageForecast"
	forecast.set_meta("selected_forecast", str(rival.get("forecast", "")))
	_set_forecast(forecast, forecast.get_meta("selected_forecast"))
	column.add_child(forecast)
	target.set_meta("forecast_label", forecast)
	var intent_detail := str(rival.get("intentDetail", rival.intent))
	target.tooltip_text = "%s\nNext action: %s\n%s%s\n%s" % [
		vitals.accessibility_name, intent_detail, matchup, _status_detail(statuses), forecast.text]
	target.tooltip_text = target.tooltip_text.strip_edges()
	target.accessibility_name = target.tooltip_text.replace("\n", ". ")
	return target


func _set_forecast(label: Label, copy: String) -> void:
	label.set_meta("forecast_source", copy)
	label.visible = not copy.is_empty()
	# A tall phone has room below each rival for a readable breakdown.
	var expand_surge := compact_layout and size.y >= 900.0 and "Surge:" in copy
	label.add_theme_font_size_override("font_size", 18 if expand_surge else 13)
	if expand_surge:
		label.add_theme_stylebox_override("normal", forecast_panel)
		label.text = copy.replace(" · Surge:", "\nSurge:").replace(" · Recoil:", "\nRecoil:")
	else:
		label.remove_theme_stylebox_override("normal")
		label.text = copy


func _select_rival(button: Button, title: String, index: int) -> void:
	if is_targeting:
		_input_action("target", index)
	elif compact_layout:
		_show_preview(title, button.tooltip_text, false, button)


func _rival_label(copy: String, font_size: int, color: Color = Color("#f0edda")) -> Label:
	var label := Label.new()
	label.text = copy
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	label.add_theme_font_size_override("font_size", font_size)
	label.add_theme_color_override("font_color", color)
	return label


func _matchup_text(rival: Dictionary) -> String:
	var element: String = rival.get("element", "")
	var attacker: String = rival.get("attackerElement", "")
	var multiplier := float(rival.get("multiplier", 1.0))
	if element.is_empty():
		return ""
	if multiplier < 1.0:
		return "%s · Resists %s −%d%%" % [element, attacker, roundi((1.0 - multiplier) * 100.0)]
	if multiplier > 1.0:
		return "%s · Weak to %s +%d%%" % [element, attacker, roundi((multiplier - 1.0) * 100.0)]
	return "%s · Neutral vs %s" % [element, attacker] if not attacker.is_empty() else element


func _status_text(statuses: Array) -> String:
	var entries := PackedStringArray()
	for status: Dictionary in statuses:
		entries.append(str(status.label))
	return " · ".join(entries)


func _status_detail(statuses: Array) -> String:
	var lines := PackedStringArray()
	for status: Dictionary in statuses:
		lines.append("%s — %s" % [status.label, status.get("detail", "")])
	return "\n" + "\n".join(lines) if not lines.is_empty() else ""


func _set_target_glow(button: Button, highlighted: bool) -> void:
	if highlighted:
		var outline := StyleBoxFlat.new()
		outline.border_color = CardFace.ENERGY_FILL
		outline.bg_color = Color("#152b3d")
		outline.set_corner_radius_all(6)
		outline.set_border_width_all(2)
		button.add_theme_stylebox_override("normal", outline)
	else:
		button.remove_theme_stylebox_override("normal")


func _render_potions(entries: Array) -> void:
	for child in potion_row.get_children():
		potion_row.remove_child(child)
		child.queue_free()
	for index in entries.size():
		var potion := Button.new()
		potion.text = entries[index].name
		potion.tooltip_text = "Potion · No energy cost\n" + str(entries[index].text)
		potion.accessibility_name = "%s potion. %s" % [potion.text, entries[index].text]
		potion.custom_minimum_size.y = 54 if compact_layout else 43
		var normal := StyleBoxFlat.new()
		normal.bg_color = Color("#f3d48c")
		normal.set_corner_radius_all(8)
		normal.content_margin_left = 8
		normal.content_margin_right = 8
		var hover: StyleBoxFlat = normal.duplicate()
		hover.bg_color = Color("#ffe5aa")
		potion.add_theme_stylebox_override("normal", normal)
		potion.add_theme_stylebox_override("hover", hover)
		potion.add_theme_stylebox_override("pressed", hover)
		for color_name in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]:
			potion.add_theme_color_override(color_name, Color("#322207"))
		potion.pressed.connect(_input_action.bind("potion", index))
		potion_row.add_child(potion)


func _sync_zones(hand_data: Array, discard_data: Array, back_data: Array) -> void:
	var zones: Array[CardContainer] = [hand, discard, draw_pile]
	var data := [hand_data, discard_data, back_data]
	var spare: Array = []
	var desired: Array = [[], [], []]
	# Prefer cards already in the right zone; moved instances keep the framework tween.
	for lane in zones.size():
		var previous := zones[lane].cards_node.get_children().filter(func(card: Node) -> bool: return not card.is_queued_for_deletion())
		for info in data[lane]:
			var card := _take_matching(previous, info.id)
			desired[lane].append(card)
		spare.append_array(previous)
	for lane in zones.size():
		for index in data[lane].size():
			var info: Dictionary = data[lane][index]
			var card: Card = desired[lane][index]
			if card == null:
				card = _take_matching(spare, info.id)
			if card == null and not spare.is_empty():
				card = spare.pop_front()
			if card == null:
				card = _new_card()
				card.global_position = draw_pile.global_position
			card.moving_speed = 100000 if reduced_motion else 1600
			_set_card(card, info, lane == 0)
			var zone := zones[lane]
			if card.card_container != zone or card.get_index() != index:
				if card.card_container:
					card.card_container.remove_card(card)
				zone.add_card(card, index)
	for card: Card in spare:
		card.card_container.remove_card(card)
		card.get_parent().remove_child(card)
		card.queue_free()


func _take_matching(pool: Array, id: String) -> Card:
	for index in pool.size():
		if pool[index].card_info.get("id") == id:
			return pool.pop_at(index) as Card
	return null


func _new_card() -> Card:
	return super._create_card("strike")


func _set_card(card: Card, info: Dictionary, in_hand: bool) -> void:
	card.card_info = info
	card.card_name = info.name
	var face := card.get_node("FrontFace/TextureRect").get_child(0) as CardFace
	if in_hand:
		face.show_card(info)
	face.disabled = not in_hand or not info.enabled
	face.mouse_filter = Control.MOUSE_FILTER_STOP if in_hand else Control.MOUSE_FILTER_IGNORE
	face.modulate = Color("#ffe3a4") if info.get("selected", false) else (Color("#a9b6b8") if face.disabled else Color.WHITE)


func _can_play(card: Card) -> bool:
	return has_combat and hand.has_card(card) and card.card_info.get("enabled", false)


func _targeted(info: Dictionary) -> bool:
	return info.get("requiresTarget", info.get("targeted", false))


func _desktop_drag_info(value: Variant) -> Dictionary:
	var card: Variant = value.get("card") if value is Dictionary else null
	if not card is Card or not is_instance_valid(card) or not _can_play(card):
		return {}
	var info: Variant = value.get("info")
	return info if info is Dictionary and card.card_info == info else {}


func _can_drag_to(_pos: Vector2, value: Variant, target: int) -> bool:
	var info := _desktop_drag_info(value)
	return not info.is_empty() and _targeted(info) and _living_rival(target)


func _living_rival(target: int) -> bool:
	for rival: Dictionary in last_rivals:
		if int(rival.index) == target:
			return int(rival.hp) > 0
	return false


func _drop_target_at(position: Vector2, info: Dictionary) -> Control:
	if info.is_empty():
		return null
	if not _targeted(info):
		for player_target: Control in [player_drop, labels.player, player_vitals]:
			if player_target.get_global_rect().has_point(position):
				return player_drop
		return null
	for target: Button in rivals.get_children():
		if not target.disabled and target.get_global_rect().has_point(position):
			return target
	return null


func _set_drop_highlight(target: Control) -> void:
	var highlight: Control = labels.self_drop_hint if target == player_drop else target
	if highlighted_drop == highlight:
		return
	if is_instance_valid(highlighted_drop):
		highlighted_drop.self_modulate = Color.WHITE
	highlighted_drop = highlight
	if highlighted_drop != null:
		highlighted_drop.self_modulate = Color("#ffdf85")


func _can_drop_on_player(_pos: Vector2, value: Variant) -> bool:
	var info := _desktop_drag_info(value)
	return not info.is_empty() and not _targeted(info)


func _drop_on_player(pos: Vector2, value: Variant) -> void:
	if _can_drop_on_player(pos, value):
		_input_action("drag", int(value.info.index), -1, str(value.info.id))


func _drag_to(pos: Vector2, value: Variant, target: int) -> void:
	if _can_drag_to(pos, value, target):
		_input_action("drag", int(value.info.index), target, str(value.info.id))


func _play(card: Card) -> void:
	if _can_play(card):
		_input_action("card", int(card.card_info.index))


func _end_turn() -> void:
	_input_action("end")


func _unhandled_key_input(event: InputEvent) -> void:
	if card_preview.visible and event.is_action_pressed("ui_cancel"):
		_close_preview()
		get_viewport().set_input_as_handled()
	elif is_targeting and event.is_action_pressed("ui_cancel"):
		_input_action("cancel")
		get_viewport().set_input_as_handled()


func _input_action(kind: String, index: int = -1, target: int = -1, card_id: String = "") -> void:
	if card_preview.visible or run_ui.has_modal():
		return
	if INSPECTION_TITLES.has(kind):
		run_ui.inspect(INSPECTION_TITLES[kind], inspections.get(kind, []))
	elif bridge != null:
		bridge.input(kind, index, target, card_id)


func _notification(what: int) -> void:
	if not has_combat or not labels.has("self_drop_hint"):
		return
	if what == NOTIFICATION_DRAG_BEGIN:
		_show_drag_targets(_desktop_drag_info(get_viewport().gui_get_drag_data()))
	elif what == NOTIFICATION_DRAG_END:
		_show_drag_targets({})
		_set_drop_highlight(null)


func _show_drag_targets(info: Dictionary) -> void:
	var dragging := not info.is_empty()
	labels.self_drop_hint.visible = dragging and not _targeted(info)
	for target: Button in rivals.get_children():
		var index := int(target.get_meta("index"))
		var forecast: Label = target.get_meta("forecast_label")
		var can_drop := dragging and _targeted(info) and not target.disabled
		_set_target_glow(target, can_drop or (not dragging and is_targeting and not target.disabled))
		var copy := "" if dragging else str(forecast.get_meta("selected_forecast"))
		if bridge != null and can_drop:
			copy = str(bridge.dragForecast(int(info.index), index, str(info.id)))
		_set_forecast(forecast, copy)
