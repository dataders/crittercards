extends SceneTree

const Client = preload("res://client.gd")
const CardFace = preload("res://card_face.gd")

class CombatFixture extends Client:
	var actions: Array[Array] = []

	func _ready() -> void:
		_mount_battle()

	func _input_action(kind: String, index: int = -1, target: int = -1, card_id: String = "") -> void:
		if kind in INSPECTION_TITLES:
			super._input_action(kind, index, target, card_id)
		else:
			actions.append([kind, index, target, card_id] if kind == "drag" else [kind, index, target])


var failures := PackedStringArray()


func _initialize() -> void:
	_exercise.call_deferred()


func _exercise() -> void:
	var battle := CombatFixture.new()
	battle.size = Vector2(1180, 770)
	root.add_child(battle)
	await process_frame
	var game := _snapshot(["strike", "strike", "guard"], ["brace"], 2)
	battle._apply_model(game)
	await process_frame
	var cards := battle.hand.cards_node.get_children()
	_check(cards.size() == 3 and cards[0] != cards[1], "Duplicate cards retain independent hand nodes")
	var attack := _face(cards[1])
	var energy: Label = battle.labels.energy
	_check(attack.cost_label.text == "1" and energy.text == "3", "Card and turn costs display")
	_check(attack.cost_label.get_theme_stylebox("normal").bg_color == energy.get_theme_stylebox("normal").bg_color, "Card and turn energy use the same badge")
	_check(attack.illustration.texture != null and attack.illustration.texture != _face(cards[2]).illustration.texture, "Hand uses individual card artwork")
	attack.pressed.emit()
	_check(battle.actions == [["card", 1, -1]], "Card tap sends its own slot")
	var preview: Control = attack._make_drag_preview(Vector2(24, 39))
	var preview_face: Button = preview.get_child(0)
	_check(preview_face.position == Vector2(-24, -39), "Illustrated drag preview preserves grab point")
	_check(preview_face.get_node("Illustration").texture == attack.illustration.texture, "Drag preview shows the full face")
	preview.free()

	for invalid in [-1, 1, 99]:
		battle._drag_to(Vector2.ZERO, _drag_data(cards[1]), invalid)
	battle._drag_to(Vector2.ZERO, _drag_data(cards[2]), 0)
	battle._drop_on_player(Vector2.ZERO, _drag_data(cards[1]))
	battle._drag_to(Vector2.ZERO, _drag_data(cards[1]), 0)
	battle._drop_on_player(Vector2.ZERO, _drag_data(cards[2]))
	_check(battle.actions == [["card", 1, -1], ["drag", 1, 0, "strike"], ["drag", 2, -1, "guard"]], "Only valid target and self drops dispatch")

	var stale_payload := _drag_data(cards[1])
	stale_payload.info.id = "jab"
	battle._drag_to(Vector2.ZERO, stale_payload, 0)
	_check(battle.actions.size() == 3, "A drag with stale card metadata cannot submit a new card")

	var compact := game.duplicate(true)
	compact.targeting = true
	compact.rivals[0].forecast = "Hit: 6 HP loss"
	battle.size = Vector2(640, 620)
	battle._apply_model(compact)
	await process_frame
	var rival: Button = battle.rivals.get_child(0)
	var intent: Label = rival.find_child("Intent", true, false)
	var vital: ProgressBar = rival.find_children("*", "ProgressBar", true, false)[0]
	var matchup: Label = rival.find_child("Matchup", true, false)
	var forecast: Label = rival.find_child("DamageForecast", true, false)
	_check(intent.text == "Gain 11 Block" and intent.global_position.y < vital.global_position.y and "7 Block" in rival.tooltip_text, "Next block intent is above current HP and Block")
	_check(matchup.text == "Tide · Resists Stone −25%" and "loses one stack" in rival.tooltip_text, "Rival matchup and poison details remain visible")
	_check(forecast.text == "Hit: 6 HP loss" and rival.has_theme_stylebox_override("normal"), "Aimed damage and local target cue appear")
	_check(battle.labels.incoming.text == "End turn · 4 HP loss" and "absorbs 7" in battle.labels.incoming.tooltip_text, "Round forecast distinguishes damage and Block")
	_check(rival.get_global_rect().end.x < 640 and forecast.get_global_rect().end.y < battle.potion_row.global_position.y, "Rival panel fits the compact canvas and stays above potions")
	_check(battle.buttons.turn.get_global_rect().end.y <= 620 and battle.buttons.draw_pile.get_global_rect().end.y <= 620, "Combat controls are inside the compact canvas")
	var cancel := InputEventAction.new()
	cancel.action = "ui_cancel"
	cancel.pressed = true
	battle._unhandled_key_input(cancel)
	_check(battle.actions.back() == ["cancel", -1, -1], "Keyboard cancel clears aim through the bridge")

	var draw_button: Button = battle.buttons.draw_pile
	draw_button.grab_focus()
	draw_button.pressed.emit()
	await process_frame
	var inspected := battle.run_ui._modal_body.find_children("*", "Button", true, false)
	var inspected_art: Texture2D
	for item in inspected:
		if item is CardFace:
			inspected_art = item.illustration.texture
	_check(inspected_art == attack.illustration.texture, "Draw inspection uses the same artwork and face component as the hand")
	battle.run_ui._close_modal()
	await process_frame
	_check(draw_button.has_focus(), "Closing draw inspection restores focus")

	var pending := _snapshot(["strike", "guard"], ["brace", "strike"], 2)
	pending.enabled = false
	for card in pending.hand:
		card.enabled = false
	battle._apply_model(pending)
	var pending_card: Card = battle.hand.cards_node.get_child(0)
	_check(_face(pending_card).disabled and not battle._can_drag_to(Vector2.ZERO, _drag_data(pending_card), 0), "Pending turn blocks card input while cards move")
	battle._apply_model(_snapshot(["brace", "strike", "guard"], [], 1))
	await process_frame
	_check(_ids(battle.hand) == ["brace", "strike", "guard"] and _ids(battle.draw_pile) == ["_back"] and _ids(battle.discard).is_empty(), "Reshuffle reconciles cards across all zones")
	for card: Card in battle.draw_pile.cards_node.get_children():
		_check(not card.show_front and _face(card).disabled, "Draw pile never exposes a drag source")
	await _exercise_secret_star(battle)
	await _exercise_touch(battle)
	await _exercise_surge_forecast(battle)
	var phone_face := CardFace.new()
	battle.add_child(phone_face)
	phone_face.show_card({"id": "cover", "name": "Stand Together", "cost": "1", "text": "Gain 11 Block."})
	await process_frame
	var title := phone_face.name_label
	_check(title.get_line_count() == 2 and title.get_visible_line_count() == 2, "Phone cards display both title lines")
	_check(title.position.y + title.size.y <= phone_face.illustration.position.y, "Title fits above the card illustration")
	phone_face.queue_free()
	battle._apply_model({"active": false, "run_ui": {"screen": "map"}})
	_check(not battle.hand.visible and not battle.buttons.turn.visible, "Leaving battle hides native input")
	battle.queue_free()
	await process_frame

	if failures.is_empty():
		print("Combat UI smoke passed")
	else:
		for failure in failures:
			printerr(failure)
	quit(int(not failures.is_empty()))


func _exercise_surge_forecast(battle: CombatFixture) -> void:
	var game := _snapshot(["strike", "guard"], [], 2)
	game.compact = true
	game.targeting = true
	game.rivals[0].forecast = "Hit: 4 HP loss · 6 blocked · Surge: Pip loses 1 HP · Recoil: 23 HP here, 20 HP to other rivals"
	battle.size = Vector2(640, 1100)
	battle._apply_model(game)
	await process_frame
	var rival: Button = battle.rivals.get_child(0)
	var forecast: Label = rival.find_child("DamageForecast", true, false)
	_check(forecast.text.split("\n").size() == 3, "Tall touch forecasts put Hit, Surge and Recoil on their own lines")
	_check(forecast.get_theme_font_size("font_size") == 18 and forecast.has_theme_stylebox_override("normal"), "Tall touch forecasts use larger type and a solid background")
	_check(forecast.get_global_rect().end.y < battle.touch_cards.global_position.y, "Tall touch forecast stays above the hand")
	battle.size = Vector2(640, 620)
	await process_frame
	_check(forecast.get_theme_font_size("font_size") == 13, "Short touch layouts retain a compact forecast")


func _exercise_secret_star(battle: CombatFixture) -> void:
	var game := _snapshot(["guard", "secretStar"], [], 2)
	battle.size = Vector2(1180, 770)
	battle._apply_model(game)
	await process_frame
	var star: Card = battle.hand.cards_node.get_child(1)
	var face := _face(star)
	var variable_cost := CardFace.new()
	battle.add_child(variable_cost)
	variable_cost.show_card({"name": "Chorus", "cost": "X", "text": "Short rules.", "detail": "Repeat on the next living rival."})
	_check("Spends all remaining energy" in variable_cost.tooltip_text and "Repeat on the next living rival." in variable_cost.tooltip_text,
		"Hover and focus describe X energy and use full rules")
	variable_cost.queue_free()
	_check(face.name_label.text == "Secret Star" and face.cost_label.text == "3" and face.illustration.texture != null, "Secret Star shows its own art, name and energy")
	var preview: Control = face._make_drag_preview(Vector2(30, 20))
	battle.add_child(preview)
	var display: Button = preview.get_child(0)
	_check(display.modulate == Color.WHITE and display.get_node("Illustration").texture == face.illustration.texture, "Secret Star drag preview retains full-opacity art")
	var background: Color = display.get_theme_stylebox("normal").bg_color
	_print_and_check_contrast("title", display.get_node("Title").get_theme_color("font_color"), background)
	_print_and_check_contrast("rules", display.get_node("Description").get_theme_color("font_color"), background)
	_print_and_check_contrast("type", display.get_node("Rarity").get_theme_color("font_color"), background)
	var cost: Label = display.get_node("Cost")
	_print_and_check_contrast("energy", cost.get_theme_color("font_color"), cost.get_theme_stylebox("normal").bg_color)
	preview.queue_free()

	battle.actions.clear()
	face.grab_focus()
	_key(KEY_ENTER)
	_check(battle.actions == [["card", 1, -1]], "Focused Secret Star handles keyboard Enter")
	var selected := game.duplicate(true)
	selected.targeting = true
	selected.hand[1].selected = true
	selected.rivals[0].forecast = "Hit: 12 HP loss · 7 blocked"
	battle._apply_model(selected)
	await process_frame
	var target: Button = battle.rivals.get_child(0)
	_check(target.has_focus(), "Arming Secret Star puts keyboard focus on the first legal rival")
	_key(KEY_ESCAPE)
	_check(battle.actions == [["card", 1, -1], ["cancel", -1, -1]], "Escape cancels Secret Star without a target submission")
	battle._apply_model(game)
	await process_frame
	_check(_ids(battle.hand) == ["guard", "secretStar"] and battle.labels.energy.text == "3", "Canceled Secret Star leaves the hand and energy intact")
	face.grab_focus()
	_key(KEY_ENTER)
	battle._apply_model(selected)
	await process_frame
	_key(KEY_ENTER)
	_check(battle.actions.slice(-2) == [["card", 1, -1], ["target", 0, -1]], "Keyboard Secret Star arms then submits its legal rival exactly once")

	battle.actions.clear()
	battle._apply_model(game)
	await process_frame
	battle._drag_to(Vector2.ZERO, _drag_data(star), 1)
	battle._drop_on_player(Vector2.ZERO, _drag_data(star))
	_check(battle.actions.is_empty(), "Dropping Secret Star on a defeated rival or the player spends nothing")
	battle._drag_to(Vector2.ZERO, _drag_data(star), 2)
	_check(battle.actions == [["drag", 1, 2, "secretStar"]], "Secret Star drag submits the target and exact hand slot")


func _key(code: Key) -> void:
	for value in [true, false]:
		var event := InputEventKey.new()
		event.keycode = code
		event.physical_keycode = code
		event.pressed = value
		root.push_input(event)


func _print_and_check_contrast(part: String, foreground: Color, background: Color) -> void:
	var a := _luminance(foreground)
	var b := _luminance(background)
	var contrast := (maxf(a, b) + 0.05) / (minf(a, b) + 0.05)
	print("Secret Star drag %s #%s on #%s %.3f:1" % [part, foreground.to_html(false), background.to_html(false), contrast])
	_check(contrast >= 4.5, "Secret Star drag %s contrast meets 4.5:1" % part)


func _luminance(color: Color) -> float:
	var linear := color.srgb_to_linear()
	return linear.r * 0.2126 + linear.g * 0.7152 + linear.b * 0.0722


func _exercise_touch(battle: CombatFixture) -> void:
	var game := _snapshot(["strike", "strike", "guard", "guard", "brace"], [], 3)
	game.hand[1].detail = "Full rules for the held strike."
	game.compact = true
	battle.size = Vector2(640, 1080)
	battle._apply_model(game)
	await process_frame
	_check(not battle.hand.visible and battle.touch_cards.visible, "Phone selects the touch grid")
	var card: CardFace = battle.touch_cards.get_child(1)
	_check(card.illustration.texture != null and card.get_global_rect().end.y < battle.buttons.turn.global_position.y, "Phone card has shared art and fits above bottom controls")
	var previous_actions := battle.actions.size()
	var card_point := card.get_global_rect().get_center()
	_touch_mouse(battle, card_point, true)
	battle._show_held_preview()
	_check(battle.card_preview.visible and battle.preview_face.illustration.texture == card.illustration.texture and battle.preview_text.text == "Full rules for the held strike.", "Long press previews the actual card and full rules")
	_touch_mouse(battle, card_point, false)
	_check(previous_actions == battle.actions.size(), "Inspecting a card does not play it")
	battle._close_preview()
	_touch_mouse(battle, card_point, true)
	_touch_mouse(battle, card_point, false)
	_check(battle.actions.back() == ["card", 1, -1], "A subsequent tap plays the same hand slot")

	var living_button: Button = battle.rivals.get_child(0)
	var target_point := living_button.get_global_rect().get_center()
	var dead_button: Button = battle.rivals.get_child(1)
	var dead_point := dead_button.get_global_rect().get_center()
	var self_point := battle.player_drop.get_global_rect().get_center()
	previous_actions = battle.actions.size()
	_touch_mouse(battle, card_point, true)
	_touch_move(battle, dead_point)
	_check(is_instance_valid(battle.touch_drag_preview) and living_button.has_theme_stylebox_override("normal"), "Touch drag shows the illustrated face and legal targets")
	_touch_mouse(battle, dead_point, false)
	_check(previous_actions == battle.actions.size(), "Dragging to a defeated rival cannot play the card")
	_touch_mouse(battle, card_point, true)
	_touch_move(battle, target_point)
	_touch_mouse(battle, target_point, false)
	_check(battle.actions.back() == ["drag", 1, 0, "strike"], "Touch drag submits exact card ID and target")
	var guard: CardFace = battle.touch_cards.get_child(2)
	var guard_point := guard.get_global_rect().get_center()
	_touch_mouse(battle, guard_point, true)
	_touch_move(battle, self_point)
	_touch_mouse(battle, self_point, false)
	_check(battle.actions.back() == ["drag", 2, -1, "guard"], "Touch support drops onto the player")
	previous_actions = battle.actions.size()
	_touch_mouse(battle, card_point, true)
	_touch_move(battle, target_point)
	var swapped := game.duplicate(true)
	swapped.hand[1] = _make_card("guard", 1)
	battle._apply_model(swapped)
	_touch_mouse(battle, target_point, false)
	_check(previous_actions == battle.actions.size() and not is_instance_valid(battle.touch_drag_preview),
		"A changed touch slot cancels the hold and clears the ghost")
	battle._apply_model(game)
	await process_frame

	var companion_point: Vector2 = battle.buttons.companion.get_global_rect().get_center()
	_touch_mouse(battle, companion_point, true)
	battle._show_held_preview()
	_check("Gain 2 Block." in battle.preview_text.text and not battle.preview_face.visible, "Long press describes the companion")
	_touch_mouse(battle, companion_point, false)
	battle._close_preview()

	battle.run_ui.inspect("Draw pile", game.inspections.draw)
	await process_frame
	_touch_mouse(battle, card_point, true)
	_check(battle.held_index == -1, "Pile modal owns touch input above the battle")
	battle.run_ui._close_modal()


func _touch_mouse(battle: CombatFixture, position: Vector2, pressed: bool) -> void:
	var event := InputEventMouseButton.new()
	event.button_index = MOUSE_BUTTON_LEFT
	event.position = position
	event.pressed = pressed
	battle._input(event)


func _touch_move(battle: CombatFixture, position: Vector2) -> void:
	var motion := InputEventMouseMotion.new()
	motion.position = position
	battle._input(motion)


func _drag_data(card: Card) -> Dictionary:
	return {"card": card, "info": card.card_info.duplicate(true)}


func _check(passed: bool, message: String) -> void:
	if not passed:
		failures.append(message)


func _face(card: Card) -> CardFace:
	return card.get_node("FrontFace/TextureRect").get_child(0)


func _ids(zone: CardContainer) -> Array:
	return zone.cards_node.get_children().map(func(card: Card) -> String: return card.card_info.id)


func _snapshot(hand: Array, discard: Array, draw: int) -> Dictionary:
	var hand_cards: Array = []
	var discard_cards: Array = []
	for index in hand.size():
		hand_cards.append(_make_card(hand[index], index))
	for index in discard.size():
		discard_cards.append(_make_card(discard[index], index))
	return {
		"active": true, "enabled": true, "targeting": false, "reducedMotion": true,
		"round": 1, "energy": 3, "title": "Combat fixture",
		"companion": true, "companionAnimal": "hare", "companionName": "Pip",
		"companionMove": {"name": "Moonbound Kick", "detail": "Deal 4 damage. Gain 2 Block.", "used": false, "selected": false},
		"potions": [{"name": "Potion", "text": "Restore HP."}],
		"player": {"name": "Hudson", "animal": "hudson", "hp": 37, "maxHp": 45, "block": 7, "skin": null},
		"incoming": {"incoming": 11, "blocked": 7, "hpLoss": 4},
		"rivals": [
			{"index": 0, "name": "Ratchet", "animal": "raccoon", "hp": 12, "maxHp": 12, "block": 7, "skin": null,
				"intentType": "guard", "intent": "Gain 11 Block", "element": "Tide", "attackerElement": "Stone", "multiplier": 0.75,
				"statuses": [{"key": "poison", "label": "3 Poison", "detail": "Acts and loses one stack."}]},
			{"index": 1, "name": "Ironhide", "animal": "badger", "hp": 0, "maxHp": 12, "block": 0,
				"skin": null, "intentType": "", "intent": "Defeated"},
			{"index": 2, "name": "Glasswing", "animal": "magpie", "hp": 20, "maxHp": 24, "block": 0,
				"skin": null, "intentType": "teamAttack", "intent": "Hits both players for 15 and applies Frail"},
		],
		"inspections": {"draw": [_make_card("strike", 0)], "discard": [_make_card("brace", 0)]},
		"run_ui": {"screen": "combat"},
		"hand": hand_cards, "discard": discard_cards, "draw": draw,
	}


func _make_card(id: String, index: int) -> Dictionary:
	var is_star := id == "secretStar"
	var attack := id == "strike" or is_star
	return {
		"id": id, "index": index, "name": "Secret Star" if is_star else ("Claw Strike" if attack else "Hold Fast"), "cost": 3 if is_star else 1,
		"text": "Deal 20 damage. Exhaust." if is_star else ("Deal 6 damage." if attack else "Gain 8 Block."),
		"rarity": "Signature" if is_star else "Common",
		"type": "attack" if attack else "skill", "enabled": true, "requiresTarget": attack,
	}
