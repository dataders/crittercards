extends "res://battle.gd"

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
const SHIELD_POINTS := [Vector2(0, 1), Vector2(10, 1), Vector2(9, 7), Vector2(5, 11), Vector2(1, 7)]
const SWORD_POINTS := [Vector2(10, 0), Vector2(10, 3), Vector2(5, 8), Vector2(6, 9),
	Vector2(5, 10), Vector2(3, 8), Vector2(1, 10), Vector2(0, 9), Vector2(2, 7),
	Vector2(0, 5), Vector2(1, 4), Vector2(2, 5), Vector2(7, 0)]

var bridge: JavaScriptObject
var callback: JavaScriptObject
var rivals := GridContainer.new()
var potion_row := HBoxContainer.new()
var player_vitals: HBoxContainer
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
var held_potion := false
var hold_start := Vector2.ZERO
var hold_cancelled := false
var touch_drag := Label.new()
var rival_targets: Array[Button] = []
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
	for pile in ["draw", "discard"]:
		_make_button(pile + "_pile", "", _input_action.bind(pile))
		var area: Button = buttons[pile + "_pile"]
		area.flat = true
		area.tooltip_text = "Inspect " + pile + " pile"
		area.accessibility_name = area.tooltip_text
		area.z_index = 25
	rivals.add_theme_constant_override("v_separation", 5)
	rivals.add_theme_constant_override("h_separation", 14)
	potion_row.add_theme_constant_override("separation", 5)
	potion_row.alignment = BoxContainer.ALIGNMENT_CENTER
	add_child(rivals)
	add_child(potion_row)
	add_child(touch_cards)
	touch_cards.hide()
	_setup_card_preview()
	for control in [hudson, labels.player, player_vitals]:
		control.mouse_filter = Control.MOUSE_FILTER_STOP
		control.set_drag_forwarding(Callable(), _can_drag_to.bind(-1), _drag_to.bind(-1))
	touch_drag.mouse_filter = Control.MOUSE_FILTER_IGNORE
	touch_drag.z_index = 50
	touch_drag.hide()
	var drag_style := StyleBoxFlat.new()
	drag_style.bg_color = Color("#174876")
	drag_style.set_corner_radius_all(8)
	drag_style.content_margin_left = 8
	drag_style.content_margin_right = 8
	touch_drag.add_theme_stylebox_override("normal", drag_style)
	add_child(touch_drag)
	player_vitals = _vitals(true)
	add_child(player_vitals)
	resized.connect(_layout)
	_layout()
	callback = JavaScriptBridge.create_callback(_receive)
	bridge.attachView(callback)
	buttons.turn.grab_focus()


func _layout() -> void:
	super._layout()
	if compact_layout:
		_layout_touch()
		return
	rivals.columns = 1
	var center := size.x / 2.0
	var floor_y := size.y
	var arena_y := clampf((floor_y - 620.0) * 0.25 + 86.0, 86.0, 210.0)
	_place(hudson, Vector2(center * 0.48, arena_y), Vector2(110, 145))
	_place(labels.player, Vector2(center * 0.48, arena_y + 150), Vector2(260, 36))
	_place(player_vitals, Vector2(center * 0.48, arena_y + 188), Vector2(185, 22))
	_place(rivals, Vector2(center * 1.46, arena_y), Vector2(minf(center * 0.97, 390), 160))
	_place(potion_row, Vector2(center, floor_y - 310), Vector2(minf(size.x - 22, 610), 43))
	_place(buttons.companion, Vector2(center - 98, floor_y - 62), Vector2(150, 46))
	_place(buttons.turn, Vector2(center + 82, floor_y - 62), Vector2(150, 46))
	_place(buttons.draw_pile, Vector2(62, floor_y - 278), Vector2(100, 244))
	_place(buttons.discard_pile, Vector2(size.x - 62, floor_y - 278), Vector2(100, 244))
	_place(labels.discard_title, Vector2(size.x - 62, labels.draw_title.position.y), Vector2(110, 25))

func _layout_touch() -> void:
	var center := size.x / 2.0
	var width := size.x - 32.0
	var footer_y := size.y - 96.0
	var potion_space := 58.0 if not last_potions.is_empty() else 0.0
	var hand_height := minf(clampf(size.y * 0.32, 192.0, 350.0), footer_y - 350.0 - potion_space)
	var hand_top := footer_y - hand_height - 8.0
	_place(labels.title, Vector2(center, 4), Vector2(width, 43))
	_place(hudson, Vector2(center - 170, 51), Vector2(62, 75))
	_place(labels.player, Vector2(center + 14, 48), Vector2(250, 33))
	_place(player_vitals, Vector2(center + 14, 82), Vector2(215, 25))
	_place(labels.status, Vector2(center, 107), Vector2(width, 34))
	_place(rivals, Vector2(center, 143), Vector2(width, 170))
	rivals.columns = 2 if size.x >= 900.0 and size.x > size.y else 1
	_place(potion_row, Vector2(center, hand_top - 58), Vector2(width, 54))
	_place(touch_cards, Vector2(center, hand_top), Vector2(width, hand_height))
	_fit_touch_cards()
	var lane := width / 4.0
	for index in range(4):
		var key: String = ["draw_pile", "discard_pile", "companion", "turn"][index]
		_place(buttons[key], Vector2(16.0 + lane * (index + 0.5), footer_y), Vector2(lane - 6.0, 90))

func _set_compact_layout(enabled: bool) -> void:
	if compact_layout == enabled:
		return
	compact_layout = enabled
	_cancel_hold()
	card_preview.hide()
	touch_cards.visible = enabled
	for zone in [hand, draw_pile, discard]:
		zone.visible = not enabled
		if enabled:
			zone.clear_cards()
	for key in ["draw_title", "draw", "discard_title", "discard"]:
		labels[key].visible = not enabled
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
		var card := Button.new()
		card.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		card.clip_text = true
		card.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		var normal := StyleBoxFlat.new()
		normal.bg_color = Color("#192d22")
		normal.border_color = Color("#819783")
		normal.set_border_width_all(2)
		normal.set_corner_radius_all(8)
		normal.content_margin_left = 8
		normal.content_margin_right = 8
		normal.content_margin_top = 7
		normal.content_margin_bottom = 7
		card.add_theme_stylebox_override("normal", normal)
		var pressed: StyleBoxFlat = normal.duplicate()
		pressed.bg_color = Color("#355640")
		pressed.border_color = Color("#fae0a2")
		card.add_theme_stylebox_override("hover", pressed)
		card.add_theme_stylebox_override("pressed", pressed)
		var disabled_style: StyleBoxFlat = normal.duplicate()
		disabled_style.bg_color = Color("#25302a")
		card.add_theme_stylebox_override("disabled", disabled_style)
		card.pressed.connect(_input_action.bind("card", touch_cards.get_child_count()))
		card.add_child(_energy_badge(32))
		touch_cards.add_child(card)
	for index in touch_cards.get_child_count():
		var card: Button = touch_cards.get_child(index)
		card.visible = index < entries.size()
		if not card.visible:
			continue
		var info: Dictionary = entries[index]
		card.get_child(0).text = str(info.cost)
		card.tooltip_text = _card_details(info)
		card.accessibility_name = card.tooltip_text
		card.disabled = not info.enabled
		card.modulate = Color("#ffdf85") if info.get("selected", false) else Color.WHITE

func _fit_touch_cards() -> void:
	var count := touch_entries.size()
	if count == 0:
		return
	var width := touch_cards.size.x
	var height := touch_cards.size.y
	var columns := mini(count, maxi(3, floori(width / 185.0)))
	if columns == 3 and count > 6:
		columns = 4
	var rows := ceili(float(count) / columns)
	var tile_width := (width - (columns - 1) * 8.0) / columns
	var tile_height := (height - (rows - 1) * 8.0) / rows
	var description_fits := tile_height >= 125.0 and tile_width >= 140.0
	for index in count:
		var card: Button = touch_cards.get_child(index)
		var info: Dictionary = touch_entries[index]
		var caption := "\n%s" % info.name
		card.text = caption + "\n" + info.text if description_fits and info.text.length() <= 24 else caption
		card.add_theme_font_size_override("font_size", 20 if tile_height >= 78.0 else 17)
		card.position = Vector2((index % columns) * (tile_width + 8.0), floorf(float(index) / columns) * (tile_height + 8.0))
		card.size = Vector2(tile_width, tile_height)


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
	preview_title.add_theme_font_size_override("font_size", 31)
	preview_text.add_theme_font_size_override("font_size", 25)
	preview_close.text = "Close"
	preview_close.custom_minimum_size.y = 88
	preview_close.add_theme_font_size_override("font_size", 24)
	preview_close.pressed.connect(card_preview.hide)
	content.add_child(preview_close)
	card_preview.hide()


func _show_held_preview() -> void:
	if held_index < 0 or hold_cancelled:
		return
	if held_potion:
		var potion: Dictionary = last_potions[held_index]
		preview_title.text = potion.name
		preview_text.text = potion.text
	else:
		var card: Dictionary = touch_entries[held_index]
		preview_title.text = "%s · %s Energy" % [card.name, card.cost]
		preview_text.text = card.get("detail", card.text)
	preview_panel.custom_minimum_size.x = minf(560.0, size.x - 48.0)
	card_preview.show()
	preview_close.grab_focus()


func _cancel_hold() -> void:
	touch_drag.hide()
	_set_drop_highlight(null)
	inspect_timer.stop()
	held_index = -1
	held_potion = false
	hold_cancelled = false


func _start_hold(index: int, position: Vector2, is_potion: bool) -> void:
	held_index = index
	held_potion = is_potion
	hold_start = position
	hold_cancelled = false
	inspect_timer.start()
	get_viewport().set_input_as_handled()


func _input(event: InputEvent) -> void:
	if not compact_layout or not has_combat:
		return
	if event is InputEventMouseMotion and held_index >= 0 and not card_preview.visible:
		if not hold_cancelled and event.position.distance_to(hold_start) > 20.0:
			hold_cancelled = true
			inspect_timer.stop()
			if not held_potion and touch_entries[held_index].enabled:
				var info: Dictionary = touch_entries[held_index]
				touch_drag.text = "%s  %s" % [info.cost, info.name]
				touch_drag.reset_size()
				touch_drag.show()
		if touch_drag.visible:
			touch_drag.position = Vector2(clampf(event.position.x - touch_drag.size.x / 2, 0, maxf(0, size.x - touch_drag.size.x)), maxf(0, event.position.y - touch_drag.size.y - 12))
			_set_drop_highlight(_drop_target_at(event.position, touch_entries[held_index]))
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if not event.pressed and held_index >= 0:
			var index := held_index
			var is_potion := held_potion
			var entries := last_potions if is_potion else touch_entries
			var controls := potion_row if is_potion else touch_cards
			var tap := not hold_cancelled and not card_preview.visible and index < entries.size()
			var target := _drop_target_at(event.position, entries[index]) if touch_drag.visible else null
			_cancel_hold()
			get_viewport().set_input_as_handled()
			if target != null:
				_input_action("drag", index, target.get_meta("rival_index", -1), entries[index].id)
			elif tap and controls.get_child(index).get_global_rect().has_point(event.position) and entries[index].enabled:
				_input_action("potion" if is_potion else "card", index)
		elif event.pressed and not card_preview.visible:
			for index in last_potions.size():
				if potion_row.get_child(index).get_global_rect().has_point(event.position):
					_start_hold(index, event.position, true)
					return
			for index in touch_entries.size():
				if touch_cards.get_child(index).get_global_rect().has_point(event.position):
					_start_hold(index, event.position, false)
					return


func _receive(args: Array) -> void:
	var model: Variant = JSON.parse_string(args[0])
	if not model is Dictionary:
		return
	if not model.active:
		_cancel_hold()
		card_preview.hide()
		if has_combat:
			for zone in [hand, draw_pile, discard]:
				zone.clear_cards()
		has_combat = false
		return
	has_combat = true
	_set_compact_layout(model.get("compact", false))
	is_targeting = model.targeting
	reduced_motion = model.get("reducedMotion", false)
	battle_background.texture = AREA_ART[clampi(int(model.get("area", 0)), 0, AREA_ART.size() - 1)]
	labels.title.text = model.title
	labels.player.text = "%s · %s HP" % [model.player.name, _health_text(model.player)]
	_update_vitals(player_vitals, model.player)
	var reserve := int(model.get("reserveEnergy", 0))
	var energy_label := "%s energy" % int(model.energy)
	if reserve > 0:
		energy_label += " (+%s next turn)" % reserve
	var instruction := " · Choose a rival" if is_targeting else (" · Tap a card" if compact_layout and model.enabled else ("" if model.enabled else " · Waiting"))
	labels.status.text = "Round %s · %s%s" % [int(model.round), energy_label, instruction]
	hudson.texture = _portrait(model.player.animal, model.player.skin)
	_apply_skin(hudson, model.player.skin)

	if last_rivals != model.rivals:
		_render_rivals(model.rivals)
		last_rivals = model.rivals
	if last_potions != model.potions:
		if held_potion:
			hold_cancelled = true
			inspect_timer.stop()
		_render_potions(model.potions)
		last_potions = model.potions
	for index in last_potions.size():
		potion_row.get_child(index).disabled = not last_potions[index].enabled

	if compact_layout:
		if held_index >= 0 and not held_potion and (held_index >= model.hand.size() or touch_entries[held_index].id != model.hand[held_index].id):
			_cancel_hold()
		_render_touch_hand(model.hand)
		_layout_touch()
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
	buttons.companion.disabled = not model.companion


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
	rival_targets.clear()
	for child in rivals.get_children():
		rivals.remove_child(child)
		child.queue_free()
	for rival in entries:
		var vulnerable := int(rival.get("vulnerable", 0))
		var frail := int(rival.get("frail", 0))
		var has_status: bool = rival.hp > 0 and (vulnerable > 0 or frail > 0)
		var target := Button.new()
		target.text = "%s · %s HP\n%s" % [rival.name, _health_text(rival), rival.intent]
		var damage = rival.get("damagePreview")
		if compact_layout and damage is Dictionary:
			target.text += "\n−%s HP · %s blocked" % [int(damage.hpLoss), int(damage.blocked)]
		target.tooltip_text = rival.intent
		target.custom_minimum_size.y = 88 if compact_layout else 54
		target.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		target.add_theme_font_size_override("font_size", 22 if compact_layout else 18)
		target.disabled = rival.hp <= 0
		var index := int(rival.index)
		target.pressed.connect(_input_action.bind("target", index))
		target.set_meta("rival_index", index)
		rival_targets.append(target)
		if not target.disabled:
			target.set_drag_forwarding(Callable(), _can_drag_to.bind(index), _drag_to.bind(index))
		var row := HBoxContainer.new()
		row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var portrait := TextureRect.new()
		portrait.texture = _portrait(rival.animal, rival.skin)
		portrait.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		portrait.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		portrait.custom_minimum_size.x = 46
		portrait.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_apply_skin(portrait, rival.skin)
		row.add_child(portrait)
		var details := VBoxContainer.new()
		details.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var move := HBoxContainer.new()
		if rival.hp > 0:
			var icon := _intent_icon(rival.get("intentType", ""), rival.get("intentAmount", ""), rival.intent)
			if icon != null:
				move.add_child(icon)
		target.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		move.add_child(target)
		details.add_child(move)
		var vitals := _vitals(false)
		_update_vitals(vitals, rival)
		details.add_child(vitals)
		if has_status:
			var badges := HBoxContainer.new()
			badges.add_theme_constant_override("separation", 6)
			if vulnerable > 0:
				badges.add_child(_status_badge("Vulnerable", vulnerable, Color("#ffc0a0"), "Takes 50% more damage from the next hit.", PackedVector2Array([Vector2(5, 0), Vector2(10, 5), Vector2(5, 10), Vector2(0, 5)])))
			if frail > 0:
				badges.add_child(_status_badge("Frail", frail, Color("#d7c3ff"), "Gains 3 less Block the next time it guards.", PackedVector2Array([Vector2(0, 1), Vector2(10, 1), Vector2(5, 10)])))
			details.add_child(badges)
		row.add_child(details)
		rivals.add_child(row)


func _health_text(unit: Dictionary) -> String:
	var current := int(unit.hp)
	var maximum := int(unit.get("maxHp", 0))
	return "%s/%s" % [current, maximum] if maximum > 0 else str(current)


func _intent_icon(kind: String, amount: String, description: String) -> PanelContainer:
	var badge: PanelContainer
	if kind in ["guard", "shadowWard"]:
		badge = _status_badge(amount, 1, Color("#a8ddec"), "Defend · " + description, PackedVector2Array(SHIELD_POINTS), 1.7)
	elif kind in ["attack", "frailAttack", "teamAttack", "eclipse", "openingSurge", "crownCurse"]:
		badge = _status_badge(amount, 1, Color("#ffb194"), "Attack · " + description, PackedVector2Array(SWORD_POINTS), 1.7)
	if badge != null:
		badge.accessibility_name = badge.tooltip_text
		badge.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		badge.custom_minimum_size.y = 30
	return badge


func _vitals(ally: bool) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 7)
	var bar := ProgressBar.new()
	bar.name = "Health"
	bar.show_percentage = false
	bar.custom_minimum_size.y = 9
	bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bar.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	for theme_name in ["background", "fill"]:
		var style := StyleBoxFlat.new()
		style.set_corner_radius_all(4)
		style.bg_color = Color("#342925") if theme_name == "background" else (Color("#9fc494") if ally else Color("#df866d"))
		bar.add_theme_stylebox_override(theme_name, style)
	row.add_child(bar)
	var shield := _status_badge("0", 1, Color("#c3e6f2"), "Block absorbs damage before it reaches HP.", PackedVector2Array(SHIELD_POINTS))
	shield.name = "Block"
	row.add_child(shield)
	return row


func _update_vitals(row: HBoxContainer, unit: Dictionary) -> void:
	var bar := row.get_node("Health") as ProgressBar
	bar.max_value = maxf(1, float(unit.get("maxHp", unit.hp)))
	bar.value = float(unit.hp)
	bar.tooltip_text = _health_text(unit) + " HP"
	var shield := row.get_node("Block") as PanelContainer
	var amount := int(unit.block)
	shield.get_node("Text/Caption").text = str(amount)
	shield.modulate.a = 1.0 if amount > 0 else 0.65
	shield.accessibility_name = "%s Block" % amount


func _status_badge(label: String, stacks: int, ink: Color, description: String, shape: PackedVector2Array, icon_scale: float = 1.0) -> PanelContainer:
	var badge := PanelContainer.new()
	var style := StyleBoxFlat.new()
	style.bg_color = Color("#172a21")
	style.border_color = ink.darkened(0.45)
	style.set_border_width_all(1)
	style.set_corner_radius_all(4)
	style.content_margin_left = 6
	style.content_margin_right = 6
	badge.add_theme_stylebox_override("panel", style)
	badge.tooltip_text = description
	var row := HBoxContainer.new()
	row.name = "Text"
	row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	badge.add_child(row)
	var icon := Control.new()
	icon.custom_minimum_size = Vector2(10, 11) * icon_scale
	icon.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var polygon := Polygon2D.new()
	polygon.polygon = shape
	polygon.color = ink
	polygon.scale = Vector2.ONE * icon_scale
	icon.add_child(polygon)
	row.add_child(icon)
	var caption := Label.new()
	caption.name = "Caption"
	caption.text = "%s ×%s" % [label, stacks] if stacks > 1 else label
	caption.visible = not label.is_empty()
	caption.add_theme_color_override("font_color", ink)
	caption.add_theme_font_size_override("font_size", 20 if icon_scale > 1.0 else 14)
	row.add_child(caption)
	return badge


func _render_potions(entries: Array) -> void:
	for child in potion_row.get_children():
		potion_row.remove_child(child)
		child.queue_free()
	for index in entries.size():
		var potion := Button.new()
		potion.text = entries[index].name
		potion.tooltip_text = entries[index].text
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
		var previous := zones[lane].cards_node.get_children()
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
			_set_card(card, info, lane == 0)
			var zone := zones[lane]
			if card.card_container != zone or card.get_index() != index:
				if card.card_container:
					card.card_container.remove_card(card)
				zone.add_card(card, index)
	for card: Card in spare:
		card.card_container.remove_card(card)
		card.queue_free()


func _take_matching(pool: Array, id: String) -> Card:
	for index in pool.size():
		if pool[index].card_info.get("id") == id:
			return pool.pop_at(index) as Card
	return null


func _new_card() -> Card:
	var card := super._create_card("strike")
	var face: Button = card.get_node("FrontFace/TextureRect").get_child(0)
	face.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	face.add_theme_font_size_override("font_size", 11)
	face.add_child(_energy_badge())
	return card


func _set_card(card: Card, info: Dictionary, in_hand: bool) -> void:
	card.card_info = info
	card.moving_speed = 1000000 if reduced_motion else 1600
	card.card_name = info.name
	var face: Button = card.get_node("FrontFace/TextureRect").get_child(0)
	face.get_child(0).text = str(info.cost)
	face.text = "\n%s\n%s" % [info.name, info.text]
	face.tooltip_text = _card_details(info)
	face.accessibility_name = face.tooltip_text
	face.disabled = not in_hand or not info.enabled
	face.modulate = Color("#ffe3a4") if info.get("selected", false) else Color.WHITE


func _can_play(card: Card) -> bool:
	return hand.has_card(card) and card.card_info.get("enabled", false)


func _energy_badge(diameter: int = 24) -> Label:
	var badge := Label.new()
	badge.position = Vector2(4, 4)
	badge.custom_minimum_size = Vector2(diameter, diameter)
	badge.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	badge.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	badge.add_theme_font_size_override("font_size", diameter * 3 / 5)
	badge.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var style := StyleBoxFlat.new()
	style.bg_color = Color("#174876")
	style.border_color = Color("#83c6fb")
	style.set_border_width_all(1)
	style.set_corner_radius_all(diameter / 2)
	badge.add_theme_stylebox_override("normal", style)
	return badge


func _card_details(info: Dictionary) -> String:
	var cost := "Spends all remaining energy" if info.cost == "X" else "%s Energy" % info.cost
	return "%s · %s\n%s" % [info.name, cost, info.get("detail", info.text)]


func _drop_target_at(at: Vector2, info: Dictionary) -> Control:
	if not info.enabled:
		return null
	if info.get("targeted", true):
		for rival in rival_targets:
			if not rival.disabled and rival.get_global_rect().has_point(at):
				return rival
	else:
		for control in [hudson, labels.player, player_vitals]:
			if control.get_global_rect().has_point(at):
				return control
	return null


func _set_drop_highlight(target: Control) -> void:
	if highlighted_drop == target:
		return
	if is_instance_valid(highlighted_drop):
		highlighted_drop.self_modulate = Color.WHITE
	highlighted_drop = target
	if target != null:
		target.self_modulate = Color("#ffdf85")


func _process(_delta: float) -> void:
	if not has_combat or compact_layout:
		return
	var value: Variant = get_viewport().gui_get_drag_data()
	var target: Control
	if value is Dictionary and is_instance_valid(value.card) and value.info == value.card.card_info:
		target = _drop_target_at(get_global_mouse_position(), value.info)
	_set_drop_highlight(target)


func _can_drag_to(_pos: Vector2, value: Variant, target: int) -> bool:
	return value is Dictionary and is_instance_valid(value.card) and _can_play(value.card) \
		and value.info == value.card.card_info and value.info.get("targeted", true) == (target >= 0)


func _drag_to(pos: Vector2, value: Variant, target: int) -> void:
	if _can_drag_to(pos, value, target):
		_input_action("drag", int(value.info.index), target, value.info.id)


func _play(card: Card) -> void:
	if _can_play(card):
		_input_action("card", int(card.card_info.index))


func _end_turn() -> void:
	_input_action("end")


func _unhandled_key_input(event: InputEvent) -> void:
	if card_preview.visible and event.is_action_pressed("ui_cancel"):
		card_preview.hide()
		get_viewport().set_input_as_handled()
	elif is_targeting and event.is_action_pressed("ui_cancel"):
		_input_action("cancel")
		get_viewport().set_input_as_handled()


func _input_action(kind: String, index: int = -1, target: int = -1, card_id: String = "") -> void:
	if bridge != null and not card_preview.visible:
		bridge.input(kind, index, target, card_id)
